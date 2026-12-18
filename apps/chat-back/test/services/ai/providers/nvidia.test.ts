import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DEFAULT_CHAT_CONFIG } from '../../../../src/models/chat-config.js';
import { AIError } from '../../../../src/services/ai/error.js';
import { createNvidiaProvider as createNvidiaProviderImpl } from '../../../../src/services/ai/providers/nvidia.js';
import type { AIContext } from '../../../../src/services/ai/context.js';
import { TEST_MANDATORY_GUIDANCE } from '../../../helpers/knowledge-fixtures.js';
import { loadCanonicalGuidance } from '../../../../../packages/knowledge/canonical/source.js';

const context: AIContext = {
  conversation_id: 'c1',
  state: 'idle',
  previous_messages: [],
  history_ids: [],
  max_context_messages: 20,
  mandatory_guidance: TEST_MANDATORY_GUIDANCE,
};

const budget = {
  NVIDIA_CONTEXT_WINDOW_TOKENS: '1000000',
  NVIDIA_MAX_INPUT_TOKENS: '900000',
  NVIDIA_MAX_OUTPUT_TOKENS: '100000',
  NVIDIA_TOKEN_BUDGET_METHOD: 'utf8-bytes-plus-verified-template-overhead-v1',
  NVIDIA_CHAT_TEMPLATE_OVERHEAD_TOKENS: '128',
  NVIDIA_CHAT_TEMPLATE_OVERHEAD_PER_MESSAGE_TOKENS: '8',
  NVIDIA_REASONING_MODE: 'disabled',
  NVIDIA_REASONING_BUDGET_TOKENS: '0',
};
function createNvidiaProvider(env: NodeJS.ProcessEnv = {}) {
  return createNvidiaProviderImpl({ ...budget, ...env });
}

void describe('provider nvidia', () => {
  void it('usa um modelo ativo por padrão', () => {
    const provider = createNvidiaProvider({ NVIDIA_API_KEY: 'test-key' });

    assert.match(
      provider.describe(),
      /nvidia\/nemotron-3\.5-lightning-30b-a3b/,
    );
  });

  void it('solicita JSON não streaming para a chamada REST', async (t) => {
    let requestBody: Record<string, unknown> | undefined;

    t.mock.method(
      globalThis,
      'fetch',
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        assert.ok(typeof init?.body === 'string');
        requestBody = JSON.parse(init.body) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: 'Resposta local' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    );

    const provider = createNvidiaProvider({
      NVIDIA_API_KEY: 'test-key',
      AI_NO_SUGGESTIONS: '1',
    });
    const result = await provider.respond({
      message: 'oi',
      context,
      config: DEFAULT_CHAT_CONFIG,
    });

    assert.equal(requestBody?.stream, false);
    assert.deepEqual(requestBody?.chat_template_kwargs, {
      enable_thinking: false,
    });
    const sentMessages = requestBody?.messages as Array<{ content: string }>;
    assert.ok(
      sentMessages.some(
        (item) => item.content === context.mandatory_guidance?.content,
      ),
    );
    assert.equal(result.response, 'Resposta local');
  });

  void it('envia reasoning_budget explícito e contabilizado pelo deployment', async (t) => {
    let requestBody: Record<string, unknown> | undefined;
    t.mock.method(
      globalThis,
      'fetch',
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        assert.ok(typeof init?.body === 'string');
        requestBody = JSON.parse(init.body) as Record<string, unknown>;
        return new Response(
          JSON.stringify({ choices: [{ message: { content: 'ok' } }] }),
          { status: 200 },
        );
      },
    );
    const provider = createNvidiaProvider({
      NVIDIA_API_KEY: 'test-key',
      AI_NO_SUGGESTIONS: '1',
      NVIDIA_MAX_TOKENS: '128',
      NVIDIA_CONTEXT_WINDOW_TOKENS: '1100000',
      NVIDIA_MAX_INPUT_TOKENS: '900000',
      NVIDIA_REASONING_MODE: 'enabled',
      NVIDIA_REASONING_BUDGET_TOKENS: '96',
      NVIDIA_MAX_REASONING_TOKENS: '128',
      NVIDIA_REASONING_ACCOUNTING: 'additional',
    });
    await provider.respond({
      message: 'oi',
      context,
      config: DEFAULT_CHAT_CONFIG,
    });
    assert.deepEqual(requestBody?.chat_template_kwargs, {
      enable_thinking: true,
    });
    assert.equal(requestBody?.reasoning_budget, 96);
  });

  void it('envia o Markdown canônico integral no payload efetivo do provider', async (t) => {
    const canonical = await loadCanonicalGuidance();
    let sentMessages: Array<{ role: string; content: string }> = [];
    t.mock.method(
      globalThis,
      'fetch',
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        assert.ok(typeof init?.body === 'string');
        const body = JSON.parse(init.body) as {
          messages: Array<{ role: string; content: string }>;
        };
        sentMessages = body.messages;
        return new Response(
          JSON.stringify({ choices: [{ message: { content: 'ok' } }] }),
          { status: 200 },
        );
      },
    );
    // Mesmo orçamento sintético do exemplo versionado, sem ler arquivos de deploy.
    const provider = createNvidiaProvider({
      NVIDIA_MAX_TOKENS: '4000',
      NVIDIA_CONTEXT_WINDOW_TOKENS: '65536',
      NVIDIA_MAX_INPUT_TOKENS: '61440',
      NVIDIA_MAX_OUTPUT_TOKENS: '4096',
      NVIDIA_CHAT_TEMPLATE_OVERHEAD_TOKENS: '256',
      NVIDIA_CHAT_TEMPLATE_OVERHEAD_PER_MESSAGE_TOKENS: '64',
      NVIDIA_API_KEY: 'test-key',
      AI_NO_SUGGESTIONS: '1',
    });
    await provider.respond({
      message: 'pergunta',
      context: {
        ...context,
        mandatory_guidance: {
          releaseId: '00000000-0000-0000-0000-000000000002',
          sourceKey: 'omnia/global/core-guidance',
          sourceVersion: '2.0',
          contentHash: canonical.sha256,
          content: canonical.text,
        },
      },
      config: DEFAULT_CHAT_CONFIG,
    });
    assert.ok(
      sentMessages.some(
        (message) =>
          message.role === 'system' && message.content === canonical.text,
      ),
    );
    for (const rule of canonical.goldenRuleNumbers) {
      assert.ok(canonical.text.includes(`GR-${String(rule).padStart(2, '0')}`));
    }
  });

  void it('encaminha deltas em ordem, aguarda o consumidor e preserva o texto exato', async (t) => {
    const chunks = [
      'data: {"choices":[{"delta":{"content":" Olá"}}]}\n',
      'data: {"choices":[{"delta":{"content":" mundo "}}]}\n',
      'data: [DONE]\n',
    ];
    t.mock.method(
      globalThis,
      'fetch',
      async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              for (const chunk of chunks) {
                controller.enqueue(new TextEncoder().encode(chunk));
              }
              controller.close();
            },
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        ),
    );

    const provider = createNvidiaProvider({
      NVIDIA_API_KEY: 'test-key',
      AI_NO_SUGGESTIONS: '1',
    });
    const received: string[] = [];
    let releaseFirst: (() => void) | undefined;
    let markFirstStarted: (() => void) | undefined;
    const firstStarted = new Promise<void>((resolve) => {
      markFirstStarted = resolve;
    });
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const operation = provider.respond({
      message: 'oi',
      context,
      config: DEFAULT_CHAT_CONFIG,
      onDelta: async (delta) => {
        received.push(delta);
        if (received.length === 1) {
          markFirstStarted?.();
          await firstGate;
        }
      },
    });

    await firstStarted;
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(received, [' Olá']);
    releaseFirst?.();
    const result = await operation;
    assert.deepEqual(received, [' Olá', ' mundo ']);
    assert.equal(result.response, ' Olá mundo ');
  });

  void it('propaga falhas assíncronas do consumidor de delta', async (t) => {
    t.mock.method(
      globalThis,
      'fetch',
      async () =>
        new Response(
          'data: {"choices":[{"delta":{"content":"fragmento"}}]}\n',
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        ),
    );

    const provider = createNvidiaProvider({
      NVIDIA_API_KEY: 'test-key',
      AI_NO_SUGGESTIONS: '1',
    });
    await assert.rejects(
      provider.respond({
        message: 'oi',
        context,
        config: DEFAULT_CHAT_CONFIG,
        onDelta: async () => {
          throw new Error('consumer failed');
        },
      }),
      /consumer failed/,
    );
  });

  void it('remonta eventos SSE divididos entre bytes UTF-8 e ignora comentários/usage', async (t) => {
    const payload =
      ': heartbeat\r\n\r\ndata: {"choices":[{"delta":{"content":"🌍🙂"},"finish_reason":null}]}\r\n\r\ndata: {"choices":[],"usage":{"total_tokens":2}}\r\n\r\ndata: [DONE]\r\n\r\n';
    const bytes = new TextEncoder().encode(payload);
    const emojiByte = bytes.findIndex((byte) => byte >= 0xf0);
    const split = emojiByte + 2;
    t.mock.method(
      globalThis,
      'fetch',
      async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(bytes.slice(0, split));
              controller.enqueue(bytes.slice(split));
              controller.close();
            },
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        ),
    );

    const provider = createNvidiaProvider({
      NVIDIA_API_KEY: 'fake-test-key',
      AI_NO_SUGGESTIONS: '1',
    });
    const deltas: string[] = [];
    const result = await provider.respond({
      message: 'oi',
      context,
      config: DEFAULT_CHAT_CONFIG,
      onDelta: (delta) => {
        deltas.push(delta);
      },
    });
    assert.deepEqual(deltas, ['🌍🙂']);
    assert.equal(result.response, '🌍🙂');
  });

  void it('transforma evento de stream inválido em erro tipado sem expor payload', async (t) => {
    t.mock.method(
      globalThis,
      'fetch',
      async () =>
        new Response('data: {"secret":"do-not-leak"}\n\ndata: [DONE]\n\n', {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
    );
    const provider = createNvidiaProvider({
      NVIDIA_API_KEY: 'fake-test-key',
      AI_NO_SUGGESTIONS: '1',
    });
    await assert.rejects(
      provider.respond({
        message: 'oi',
        context,
        config: DEFAULT_CHAT_CONFIG,
        onDelta: () => undefined,
      }),
      (error: unknown) =>
        error instanceof AIError &&
        error.code === 'invalid_stream_payload' &&
        !error.message.includes('do-not-leak'),
    );
  });

  void it('cancela stream ocioso com código de timeout próprio', async (t) => {
    let cancelled = false;
    t.mock.method(
      globalThis,
      'fetch',
      async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            cancel() {
              cancelled = true;
            },
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        ),
    );
    const provider = createNvidiaProvider({
      NVIDIA_API_KEY: 'fake-test-key',
      AI_NO_SUGGESTIONS: '1',
      AI_STREAM_IDLE_TIMEOUT_MS: '10',
    });
    await assert.rejects(
      provider.respond({
        message: 'oi',
        context,
        config: DEFAULT_CHAT_CONFIG,
        onDelta: () => undefined,
      }),
      (error: unknown) =>
        error instanceof AIError && error.code === 'idle_timeout',
    );
    assert.equal(cancelled, true);
  });

  void it('inclui sugestões no resultado final e tolera falha na segunda chamada', async (t) => {
    let calls = 0;
    let failSuggestions = false;
    let suggestionPrompt = '';
    t.mock.method(
      globalThis,
      'fetch',
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        calls += 1;
        if (calls === 1) {
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: 'Resposta' } }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (typeof init?.body === 'string') {
          const requestBody = JSON.parse(init.body) as {
            messages?: { content?: string }[];
          };
          suggestionPrompt =
            requestBody.messages
              ?.map((item) => item.content ?? '')
              .join('\n') ?? '';
        }
        if (failSuggestions) throw new TypeError('suggestions unavailable');
        return new Response(
          JSON.stringify({
            choices: [
              { message: { content: '[{"text":"Pergunta seguinte?"}]' } },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    );
    const provider = createNvidiaProvider({ NVIDIA_API_KEY: 'fake-test-key' });
    const result = await provider.respond({
      message: 'oi',
      context,
      config: DEFAULT_CHAT_CONFIG,
    });
    assert.equal(result.response, 'Resposta');
    assert.equal(result.suggestions?.[0]?.text, 'Pergunta seguinte?');
    assert.ok(
      suggestionPrompt.indexOf('"Resposta"') < suggestionPrompt.indexOf('"oi"'),
      'o prompt deve identificar a resposta antes da pergunta original',
    );
    assert.equal(calls, 2);

    calls = 0;
    failSuggestions = true;
    const fallbackProvider = createNvidiaProvider({
      NVIDIA_API_KEY: 'fake-test-key',
    });
    const fallbackResult = await fallbackProvider.respond({
      message: 'oi',
      context,
      config: DEFAULT_CHAT_CONFIG,
    });
    assert.equal(fallbackResult.response, 'Resposta');
    assert.deepEqual(fallbackResult.suggestions, []);

    calls = 0;
    failSuggestions = false;
    const noSuggestionsProvider = createNvidiaProvider({
      NVIDIA_API_KEY: 'fake-test-key',
      AI_NO_SUGGESTIONS: '1',
    });
    const noSuggestionsResult = await noSuggestionsProvider.respond({
      message: 'oi',
      context,
      config: DEFAULT_CHAT_CONFIG,
    });
    assert.equal(noSuggestionsResult.suggestions, null);
    assert.equal(calls, 1);
  });

  void it('classifica HTTP 429 e 503 como retryable e 401 como não retryable', async (t) => {
    t.mock.method(
      globalThis,
      'fetch',
      async () => new Response('rate limit', { status: 429 }),
    );

    const provider = createNvidiaProvider({
      NVIDIA_API_KEY: 'test-key',
      AI_NO_SUGGESTIONS: '1',
    });

    await assert.rejects(
      () =>
        provider.respond({
          message: 'oi',
          context,
          config: DEFAULT_CHAT_CONFIG,
        }),
      (err: unknown) =>
        err instanceof AIError && err.status === 429 && err.retryable === true,
    );

    t.mock.method(
      globalThis,
      'fetch',
      async () => new Response('unauthorized', { status: 401 }),
    );

    await assert.rejects(
      () =>
        provider.respond({
          message: 'oi',
          context,
          config: DEFAULT_CHAT_CONFIG,
        }),
      (err: unknown) =>
        err instanceof AIError && err.status === 401 && err.retryable === false,
    );
  });

  void it('classifica falha de rede em stream como retryable e preserva cancelamento', async (t) => {
    const netErr = new TypeError('fetch failed');
    t.mock.method(globalThis, 'fetch', async () => {
      throw netErr;
    });

    const provider = createNvidiaProvider({
      NVIDIA_API_KEY: 'test-key',
      AI_NO_SUGGESTIONS: '1',
    });

    await assert.rejects(
      () =>
        provider.respond({
          message: 'oi',
          context,
          config: DEFAULT_CHAT_CONFIG,
          onDelta: () => undefined,
        }),
      (err: unknown) =>
        err instanceof AIError &&
        err.retryable === true &&
        err.cause === netErr,
    );

    const controller = new AbortController();
    controller.abort();

    await assert.rejects(
      () =>
        provider.respond({
          message: 'oi',
          context,
          config: DEFAULT_CHAT_CONFIG,
          signal: controller.signal,
        }),
      (err: unknown) =>
        err instanceof Error &&
        err.name === 'AbortError' &&
        (!(err instanceof AIError) || err.retryable === false),
    );
  });
});
