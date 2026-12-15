import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DEFAULT_CHAT_CONFIG } from '../../../src/models/chat-config.js';
import type { AIContext } from '../../../src/services/ai/context.js';
import { AIError } from '../../../src/services/ai/error.js';
import type {
  AIProvider,
  AIProviderRequest,
  AIProviderResponse,
} from '../../../src/services/ai/provider.js';
import { ProviderRouter } from '../../../src/services/ai/provider-router.js';
import { TEST_MANDATORY_GUIDANCE } from '../../helpers/knowledge-fixtures.js';

const baseContext: AIContext = {
  conversation_id: 'c1',
  state: 'idle',
  previous_messages: [],
  history_ids: [],
  max_context_messages: 20,
  mandatory_guidance: TEST_MANDATORY_GUIDANCE,
};

function makeProvider(
  name: string,
  handler: (req: AIProviderRequest) => Promise<AIProviderResponse>,
): AIProvider {
  return {
    name,
    describe: () => name,
    respond: handler,
  };
}

void describe('ProviderRouter', () => {
  void it('faz fallback automático em erro transitório (429) e coloca provedor em cooldown', async () => {
    let now = 1_000;
    let primaryCalls = 0;
    let secondaryCalls = 0;

    const primary = makeProvider('nvidia', async () => {
      primaryCalls += 1;
      throw new AIError('sem cota', 429);
    });
    const secondary = makeProvider('openai', async () => {
      secondaryCalls += 1;
      return { response: 'ok via openai', suggestions: null };
    });

    const router = new ProviderRouter({
      primary,
      fallbacks: [secondary],
      cooldownMs: 30_000,
      now: () => now,
    });

    const first = await router.respond({
      message: 'oi',
      context: baseContext,
      config: DEFAULT_CHAT_CONFIG,
    });
    assert.equal(first.response, 'ok via openai');
    assert.equal(primaryCalls, 1);
    assert.equal(secondaryCalls, 1);
    assert.equal(router.isInCooldown('nvidia'), true);

    // Durante o cooldown, pula nvidia e vai direto para openai
    const second = await router.respond({
      message: 'oi de novo',
      context: baseContext,
      config: DEFAULT_CHAT_CONFIG,
    });
    assert.equal(second.response, 'ok via openai');
    assert.equal(primaryCalls, 1);
    assert.equal(secondaryCalls, 2);

    // Após o cooldown expirar, volta a tentar nvidia
    now += 30_001;
    assert.equal(router.isInCooldown('nvidia'), false);
    await router.respond({
      message: 'terceira',
      context: baseContext,
      config: DEFAULT_CHAT_CONFIG,
    });
    assert.equal(primaryCalls, 2);
  });

  void it('respeita Retry-After em segundos quando presente no erro', async () => {
    let now = 10_000;
    const errWithRetry = Object.assign(new AIError('rate limit', 429), {
      retryAfter: '15',
    });

    const primary = makeProvider('nvidia', async () => {
      throw errWithRetry;
    });
    const secondary = makeProvider('openai', async () => ({
      response: 'fallback ok',
      suggestions: null,
    }));

    const router = new ProviderRouter({
      primary,
      fallbacks: [secondary],
      cooldownMs: 60_000,
      now: () => now,
    });

    await router.respond({
      message: 'oi',
      context: baseContext,
      config: DEFAULT_CHAT_CONFIG,
    });

    now += 14_000;
    assert.equal(router.isInCooldown('nvidia'), true);

    now += 2_000;
    assert.equal(router.isInCooldown('nvidia'), false);
  });

  void it('não faz fallback após o primeiro delta entregue ao cliente', async () => {
    let fallbackCalled = false;

    const primary = makeProvider('nvidia', async (req) => {
      await req.onDelta?.('parcial ');
      throw new AIError('stream caiu no meio', 503);
    });
    const secondary = makeProvider('openai', async () => {
      fallbackCalled = true;
      return { response: 'não deveria rodar', suggestions: null };
    });

    const router = new ProviderRouter({
      primary,
      fallbacks: [secondary],
    });
    const deltas: string[] = [];

    await assert.rejects(
      () =>
        router.respond({
          message: 'oi',
          context: baseContext,
          config: DEFAULT_CHAT_CONFIG,
          onDelta: async (d) => {
            deltas.push(d);
          },
        }),
      (err: unknown) => err instanceof AIError && err.status === 503,
    );

    assert.deepEqual(deltas, ['parcial ']);
    assert.equal(fallbackCalled, false);
  });

  void it('não faz fallback em erro 401 nem usa echo automaticamente', async () => {
    let fallbackCalled = false;

    const primary = makeProvider('nvidia', async () => {
      throw new AIError('não autorizado', 401);
    });
    const echo = makeProvider('echo', async () => ({
      response: 'echo',
      suggestions: null,
    }));
    const openai = makeProvider('openai', async () => {
      fallbackCalled = true;
      return { response: 'openai', suggestions: null };
    });

    const router = new ProviderRouter({
      primary,
      fallbacks: [echo, openai],
    });

    assert.deepEqual(
      router.getFallbacks().map((p) => p.name),
      ['openai'],
    );

    await assert.rejects(
      () =>
        router.respond({
          message: 'oi',
          context: baseContext,
          config: DEFAULT_CHAT_CONFIG,
        }),
      (err: unknown) => err instanceof AIError && err.status === 401,
    );

    assert.equal(fallbackCalled, false);
  });
});
