import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DEFAULT_CHAT_CONFIG } from '../../../../src/models/chat-config.js';
import type { AIContext } from '../../../../src/services/ai/context.js';
import { AIError } from '../../../../src/services/ai/error.js';
import { createOpenAICompatibleProvider } from '../../../../src/services/ai/providers/openai-compatible.js';

const context: AIContext = {
  conversation_id: 'c1',
  state: 'idle',
  previous_messages: [],
  history_ids: [],
  max_context_messages: 20,
};

void it('classifica HTTP 429 como retryable', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('quota exceeded', { status: 429 }),
  );

  const provider = createOpenAICompatibleProvider({
    OPENAI_API_KEY: 'sk-test',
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
});

void it('classifica HTTP 401 como não retryable', async (t) => {
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('bad key', { status: 401 }),
  );

  const provider = createOpenAICompatibleProvider({
    OPENAI_API_KEY: 'sk-test',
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
      err instanceof AIError && err.status === 401 && err.retryable === false,
  );
});

void it('preserva cancelamento via AbortSignal sem marcar como retryable', async () => {
  const provider = createOpenAICompatibleProvider({
    OPENAI_API_KEY: 'sk-test',
    AI_NO_SUGGESTIONS: '1',
  });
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
