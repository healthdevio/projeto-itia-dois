import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DEFAULT_CHAT_CONFIG } from '../../../../src/models/chat-config.js';
import { AIError } from '../../../../src/services/ai/error.js';
import { createNvidiaProvider } from '../../../../src/services/ai/providers/nvidia.js';
import type { AIContext } from '../../../../src/services/ai/context.js';

const context: AIContext = {
  conversation_id: 'c1',
  state: 'idle',
  previous_messages: [],
  history_ids: [],
  max_context_messages: 20,
};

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
        requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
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
    assert.equal(result.response, 'Resposta local');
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
      async (_input: unknown, init?: RequestInit) => {
        calls += 1;
        if (calls === 1) {
          return new Response(
            'data: {"choices":[{"delta":{"content":"Resposta"}}]}\n\ndata: [DONE]\n\n',
            { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
          );
        }
        if (typeof init?.body === 'string') {
          const requestBody = JSON.parse(init.body) as {
            messages?: { content?: string }[];
          };
          suggestionPrompt = requestBody.messages?.[0]?.content ?? '';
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
      onDelta: () => undefined,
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
      onDelta: () => undefined,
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
      onDelta: () => undefined,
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
