import assert from 'node:assert/strict';
import { it } from 'node:test';

import { DEFAULT_CHAT_CONFIG } from '../../../../src/models/chat-config.js';
import type { AIContext } from '../../../../src/services/ai/context.js';
import { AIError } from '../../../../src/services/ai/error.js';
import { createOpenAICompatibleProvider as createOpenAICompatibleProviderImpl } from '../../../../src/services/ai/providers/openai-compatible.js';
import { TEST_MANDATORY_GUIDANCE } from '../../../helpers/knowledge-fixtures.js';

const context: AIContext = {
  conversation_id: 'c1',
  state: 'idle',
  previous_messages: [],
  history_ids: [],
  max_context_messages: 20,
  mandatory_guidance: TEST_MANDATORY_GUIDANCE,
};

const budget = {
  OPENAI_CONTEXT_WINDOW_TOKENS: '1000000',
  OPENAI_MAX_INPUT_TOKENS: '900000',
  OPENAI_MAX_OUTPUT_TOKENS: '100000',
  OPENAI_TOKEN_BUDGET_METHOD: 'utf8-bytes-plus-verified-template-overhead-v1',
  OPENAI_CHAT_TEMPLATE_OVERHEAD_TOKENS: '128',
  OPENAI_CHAT_TEMPLATE_OVERHEAD_PER_MESSAGE_TOKENS: '8',
  OPENAI_REASONING_MODE: 'disabled',
};
function createOpenAICompatibleProvider(env: NodeJS.ProcessEnv = {}) {
  return createOpenAICompatibleProviderImpl({ ...budget, ...env });
}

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

void it('bloqueia reasoning no provider OpenAI-compatible sem transporte validado, antes do fetch', async () => {
  let called = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    called = true;
    return new Response('{}');
  };
  try {
    const provider = createOpenAICompatibleProvider({
      OPENAI_API_KEY: 'test-key',
      OPENAI_REASONING_MODE: 'enabled',
      OPENAI_REASONING_BUDGET_TOKENS: '100',
      OPENAI_MAX_REASONING_TOKENS: '100',
      OPENAI_REASONING_ACCOUNTING: 'within-output',
      AI_NO_SUGGESTIONS: '1',
    });
    await assert.rejects(
      provider.respond({ message: 'oi', context, config: DEFAULT_CHAT_CONFIG }),
      (error: unknown) =>
        error instanceof AIError &&
        error.code === 'reasoning_transport_unsupported',
    );
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
