import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createEchoProvider } from '../../../../src/services/ai/providers/echo.js';
import {
  DEFAULT_CHAT_CONFIG,
  type ChatConfig,
} from '../../../../src/models/chat-config.js';
import type { AIContext } from '../../../../src/services/ai/context.js';

const context: AIContext = {
  conversation_id: 'c1',
  state: 'idle',
  previous_messages: [],
  history_ids: [],
  max_context_messages: 20,
};

function respond(config: ChatConfig = DEFAULT_CHAT_CONFIG, env = {}) {
  const provider = createEchoProvider(env);

  return provider.respond({ message: 'oi', context, config });
}

void describe('createProvider', () => {
  void it('resolve echo pelo nome', async () => {
    const { createProvider } =
      await import('../../../../src/services/ai/provider.js');
    const provider = await createProvider({ AI_PROVIDER: 'echo' });

    assert.equal(provider.name, 'echo');
  });

  void it('resolve openai pelo nome', async () => {
    const { createProvider } =
      await import('../../../../src/services/ai/provider.js');
    const provider = await createProvider({
      AI_PROVIDER: 'openai',
      OPENAI_API_KEY: 'sk-test',
    });

    assert.equal(provider.name, 'openai');
  });

  void it('recusa provider desconhecido, dizendo os nomes', async () => {
    const { createProvider } =
      await import('../../../../src/services/ai/provider.js');

    await assert.rejects(
      () => createProvider({ AI_PROVIDER: 'desconhecido' }),
      /AI_PROVIDER deve ser um de/,
    );
  });

  void it('cai no nvidia quando AI_PROVIDER não vem', async () => {
    const { createProvider } =
      await import('../../../../src/services/ai/provider.js');
    const provider = await createProvider({ NVIDIA_API_KEY: 'x' });

    assert.equal(provider.name, 'nvidia');
  });
});
