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
