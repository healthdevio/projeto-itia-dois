import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  assertDeploymentContextBudget,
  BYTE_UPPER_BOUND_METHOD,
} from '../../../src/services/ai/limits.js';
import { AIError } from '../../../src/services/ai/error.js';

function config(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    NVIDIA_CONTEXT_WINDOW_TOKENS: '1000',
    NVIDIA_MAX_INPUT_TOKENS: '700',
    NVIDIA_MAX_OUTPUT_TOKENS: '300',
    NVIDIA_TOKEN_BUDGET_METHOD: BYTE_UPPER_BOUND_METHOD,
    NVIDIA_CHAT_TEMPLATE_OVERHEAD_TOKENS: '10',
    NVIDIA_CHAT_TEMPLATE_OVERHEAD_PER_MESSAGE_TOKENS: '2',
    NVIDIA_REASONING_MODE: 'disabled',
    NVIDIA_REASONING_BUDGET_TOKENS: '0',
    ...overrides,
  };
}

it('falha explicitamente quando o limite real do deployment não foi configurado', () => {
  assert.throws(
    () =>
      assertDeploymentContextBudget(
        [{ role: 'system', content: 'a' }],
        {},
        'NVIDIA',
        100,
        'nvidia-chat-template',
      ),
    (error: unknown) =>
      error instanceof AIError && error.code === 'context_budget_unverified',
  );
});

it('contabiliza mensagem integral e reserva de saída com limites do deployment', () => {
  const budget = assertDeploymentContextBudget(
    [
      { role: 'system', content: 'orientação 😀' },
      { role: 'user', content: 'pergunta' },
    ],
    config(),
    'NVIDIA',
    200,
    'nvidia-chat-template',
  );
  assert.ok(
    budget.inputUpperBound > Buffer.byteLength('orientação 😀pergunta'),
  );
  assert.equal(budget.contextWindow, 1000);
  assert.throws(
    () =>
      assertDeploymentContextBudget(
        [{ role: 'system', content: 'x'.repeat(800) }],
        config(),
        'NVIDIA',
        200,
        'nvidia-chat-template',
      ),
    (error: unknown) =>
      error instanceof AIError && error.code === 'context_budget_exceeded',
  );
});

it('valida janela, saída, overhead e reasoning budget do deployment', () => {
  assert.throws(
    () =>
      assertDeploymentContextBudget(
        [],
        config({ NVIDIA_CONTEXT_WINDOW_TOKENS: '200' }),
        'NVIDIA',
        200,
        'nvidia-chat-template',
      ),
    AIError,
  );
  assert.throws(
    () =>
      assertDeploymentContextBudget(
        [],
        config({ NVIDIA_CHAT_TEMPLATE_OVERHEAD_TOKENS: '-1' }),
        'NVIDIA',
        100,
        'nvidia-chat-template',
      ),
    AIError,
  );
  assert.throws(
    () =>
      assertDeploymentContextBudget(
        [],
        config({ NVIDIA_REASONING_MODE: 'enabled' }),
        'NVIDIA',
        100,
      ),
    (error: unknown) =>
      error instanceof AIError &&
      error.code === 'reasoning_transport_unsupported',
  );
  assert.throws(
    () =>
      assertDeploymentContextBudget(
        [],
        config({
          NVIDIA_REASONING_MODE: 'enabled',
          NVIDIA_REASONING_BUDGET_TOKENS: '250',
          NVIDIA_MAX_REASONING_TOKENS: '200',
          NVIDIA_REASONING_ACCOUNTING: 'within-output',
        }),
        'NVIDIA',
        100,
        'nvidia-chat-template',
      ),
    AIError,
  );

  const budget = assertDeploymentContextBudget(
    [],
    config({
      NVIDIA_CONTEXT_WINDOW_TOKENS: '1200',
      NVIDIA_MAX_INPUT_TOKENS: '700',
      NVIDIA_REASONING_MODE: 'enabled',
      NVIDIA_REASONING_BUDGET_TOKENS: '150',
      NVIDIA_MAX_REASONING_TOKENS: '200',
      NVIDIA_REASONING_ACCOUNTING: 'additional',
    }),
    'NVIDIA',
    100,
    'nvidia-chat-template',
  );
  assert.equal(budget.reasoningBudget, 150);
  assert.equal(budget.reservedGenerationTokens, 250);
});

it('bloqueia payload integral acima do limite e conserva o orçamento independente por deployment', () => {
  const mandatory = 'DOCUMENTO OBRIGATÓRIO INTEGRAL';
  assert.throws(
    () =>
      assertDeploymentContextBudget(
        [{ role: 'system', content: mandatory.repeat(30) }],
        config(),
        'NVIDIA',
        200,
        'nvidia-chat-template',
      ),
    (error: unknown) =>
      error instanceof AIError && error.code === 'context_budget_exceeded',
  );
  const other = assertDeploymentContextBudget(
    [],
    config({
      NVIDIA_CONTEXT_WINDOW_TOKENS: '2000',
      NVIDIA_MAX_INPUT_TOKENS: '1500',
    }),
    'NVIDIA',
    200,
    'nvidia-chat-template',
  );
  assert.equal(other.contextWindow, 2000);
});
