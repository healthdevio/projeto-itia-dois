import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DEFAULT_CHAT_CONFIG } from '../../../src/models/chat-config.js';
import type { Message } from '../../../src/models/message.js';
import type { AIContext } from '../../../src/services/ai/context.js';
import {
  parseFallbackProviderNames,
  resolveConfiguredProvider,
  sendToAI,
} from '../../../src/services/ai/index.js';
import { TEST_MANDATORY_GUIDANCE } from '../../helpers/knowledge-fixtures.js';

const context: AIContext = {
  conversation_id: 'c1',
  state: 'idle',
  previous_messages: [],
  history_ids: [],
  max_context_messages: 20,
  mandatory_guidance: TEST_MANDATORY_GUIDANCE,
};

const message: Message = {
  message_id: 'm1',
  message: 'olá',
  origin: 'test',
  date: new Date().toISOString(),
};

void describe('integração do roteador no serviço de IA', () => {
  void it('valida nomes em AI_PROVIDER_FALLBACKS e remove duplicatas e echo automático', () => {
    assert.deepEqual(
      parseFallbackProviderNames('openai, nvidia, echo, openai', 'nvidia'),
      ['openai'],
    );

    assert.throws(
      () => parseFallbackProviderNames('provedor_invalido', 'nvidia'),
      /AI_PROVIDER_FALLBACKS contém provedor desconhecido/,
    );
  });

  void it('executa fallback real de nvidia (429) para openai via resolveConfiguredProvider', async (t) => {
    t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
      let isNvidia = false;
      try {
        isNvidia =
          new URL(String(input)).hostname === 'integrate.api.nvidia.com';
      } catch {
        isNvidia = false;
      }

      if (isNvidia) {
        return new Response('rate limited', { status: 429 });
      }

      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'Resposta via OpenAI' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const provider = await resolveConfiguredProvider({
      AI_PROVIDER: 'nvidia',
      AI_PROVIDER_FALLBACKS: 'openai',
      NVIDIA_API_KEY: 'nv-key',
      NVIDIA_CONTEXT_WINDOW_TOKENS: '1000000',
      NVIDIA_MAX_INPUT_TOKENS: '900000',
      NVIDIA_MAX_OUTPUT_TOKENS: '100000',
      NVIDIA_TOKEN_BUDGET_METHOD:
        'utf8-bytes-plus-verified-template-overhead-v1',
      NVIDIA_CHAT_TEMPLATE_OVERHEAD_TOKENS: '128',
      NVIDIA_CHAT_TEMPLATE_OVERHEAD_PER_MESSAGE_TOKENS: '8',
      NVIDIA_REASONING_MODE: 'disabled',
      NVIDIA_REASONING_BUDGET_TOKENS: '0',
      OPENAI_API_KEY: 'oa-key',
      OPENAI_CONTEXT_WINDOW_TOKENS: '1000000',
      OPENAI_MAX_INPUT_TOKENS: '900000',
      OPENAI_MAX_OUTPUT_TOKENS: '100000',
      OPENAI_TOKEN_BUDGET_METHOD:
        'utf8-bytes-plus-verified-template-overhead-v1',
      OPENAI_CHAT_TEMPLATE_OVERHEAD_TOKENS: '128',
      OPENAI_CHAT_TEMPLATE_OVERHEAD_PER_MESSAGE_TOKENS: '8',
      OPENAI_REASONING_MODE: 'disabled',
      AI_NO_SUGGESTIONS: '1',
    });

    const result = await provider.respond({
      message: 'oi',
      context,
      config: DEFAULT_CHAT_CONFIG,
    });

    assert.equal(result.response, 'Resposta via OpenAI');
  });

  void it('preserva injeção direta de provider em sendToAI()', async () => {
    const res = await sendToAI(
      {
        message,
        context,
        config: DEFAULT_CHAT_CONFIG,
      },
      {
        name: 'custom-test',
        describe: () => 'custom',
        respond: async () => ({
          response: 'injetado',
          suggestions: null,
        }),
      },
    );

    assert.equal(res.response, 'injetado');
  });
});
