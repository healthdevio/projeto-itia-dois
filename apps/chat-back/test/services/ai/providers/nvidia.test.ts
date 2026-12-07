import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DEFAULT_CHAT_CONFIG } from '../../../../src/models/chat-config.js';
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
});
