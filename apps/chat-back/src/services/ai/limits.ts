import { AIError } from './error.js';

export const DEFAULT_MAX_RESPONSE_CHARS = 1_000_000;
export const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 30_000;
export const BYTE_UPPER_BOUND_METHOD =
  'utf8-bytes-plus-verified-template-overhead-v1';

function parsePositiveInteger(
  value: string | undefined,
  fallback: number,
  variable: string,
): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new AIError(`${variable} deve ser um inteiro positivo`, undefined, {
      code: 'invalid_configuration',
    });
  }
  return parsed;
}

export function getMaxResponseChars(
  env: NodeJS.ProcessEnv = process.env,
): number {
  return parsePositiveInteger(
    env.AI_MAX_RESPONSE_CHARS,
    DEFAULT_MAX_RESPONSE_CHARS,
    'AI_MAX_RESPONSE_CHARS',
  );
}

export function getStreamIdleTimeoutMs(
  env: NodeJS.ProcessEnv = process.env,
): number {
  return parsePositiveInteger(
    env.AI_STREAM_IDLE_TIMEOUT_MS,
    DEFAULT_STREAM_IDLE_TIMEOUT_MS,
    'AI_STREAM_IDLE_TIMEOUT_MS',
  );
}

export interface BudgetedChatMessage {
  role: string;
  content: string;
}

export type ReasoningAccounting = 'within-output' | 'additional';
export type ReasoningMode = 'enabled' | 'disabled';
export type ReasoningTransport = 'nvidia-chat-template' | 'unsupported';

export interface DeploymentContextBudget {
  method: typeof BYTE_UPPER_BOUND_METHOD;
  inputUpperBound: number;
  contextWindow: number;
  maxInput: number;
  maxOutput: number;
  reasoningMode: ReasoningMode;
  reasoningBudget: number;
  reasoningAccounting: ReasoningAccounting;
  reservedGenerationTokens: number;
}

export function assertDeploymentContextBudget(
  messages: BudgetedChatMessage[],
  env: NodeJS.ProcessEnv,
  prefix: string,
  requestedOutputTokens: number,
  reasoningTransport: ReasoningTransport = 'unsupported',
  additionalInput = '',
): DeploymentContextBudget {
  const requiredNames = [
    `${prefix}_CONTEXT_WINDOW_TOKENS`,
    `${prefix}_MAX_INPUT_TOKENS`,
    `${prefix}_MAX_OUTPUT_TOKENS`,
    `${prefix}_TOKEN_BUDGET_METHOD`,
    `${prefix}_CHAT_TEMPLATE_OVERHEAD_TOKENS`,
    `${prefix}_CHAT_TEMPLATE_OVERHEAD_PER_MESSAGE_TOKENS`,
    `${prefix}_REASONING_MODE`,
  ];
  const missing = requiredNames.filter((name) => !env[name]?.trim());
  if (missing.length) {
    throw new AIError(
      `Orçamento não verificado para ${prefix}; configure limites e método de contagem: ${missing.join(', ')}.`,
      undefined,
      { code: 'context_budget_unverified', retryable: false },
    );
  }

  if (env[`${prefix}_TOKEN_BUDGET_METHOD`] !== BYTE_UPPER_BOUND_METHOD) {
    throw new AIError(
      `Método de contagem não comprovado para ${prefix}; envio bloqueado.`,
      undefined,
      { code: 'context_budget_unverified', retryable: false },
    );
  }

  const contextWindow = parsePositiveInteger(
    env[`${prefix}_CONTEXT_WINDOW_TOKENS`],
    0,
    `${prefix}_CONTEXT_WINDOW_TOKENS`,
  );
  const maxInput = parsePositiveInteger(
    env[`${prefix}_MAX_INPUT_TOKENS`],
    0,
    `${prefix}_MAX_INPUT_TOKENS`,
  );
  const maxOutput = parsePositiveInteger(
    env[`${prefix}_MAX_OUTPUT_TOKENS`],
    0,
    `${prefix}_MAX_OUTPUT_TOKENS`,
  );
  const fixedTemplateOverhead = Number(
    env[`${prefix}_CHAT_TEMPLATE_OVERHEAD_TOKENS`],
  );
  const perMessageTemplateOverhead = Number(
    env[`${prefix}_CHAT_TEMPLATE_OVERHEAD_PER_MESSAGE_TOKENS`],
  );
  if (
    !Number.isSafeInteger(fixedTemplateOverhead) ||
    fixedTemplateOverhead < 0 ||
    !Number.isSafeInteger(perMessageTemplateOverhead) ||
    perMessageTemplateOverhead < 0
  ) {
    throw new AIError(
      'Overhead do template do deployment deve conter limites inteiros não negativos validados.',
      undefined,
      {
        code: 'invalid_context_budget',
        retryable: false,
      },
    );
  }

  const reasoningMode = env[`${prefix}_REASONING_MODE`];
  if (reasoningMode !== 'enabled' && reasoningMode !== 'disabled') {
    throw new AIError(
      `${prefix}_REASONING_MODE deve ser enabled ou disabled.`,
      undefined,
      {
        code: 'invalid_configuration',
        retryable: false,
      },
    );
  }
  if (reasoningMode === 'enabled' && reasoningTransport === 'unsupported') {
    throw new AIError(
      `O provider ${prefix} não implementa transporte seguro de reasoning_budget.`,
      undefined,
      {
        code: 'reasoning_transport_unsupported',
        retryable: false,
      },
    );
  }

  let reasoningBudget = 0;
  let reasoningAccounting: ReasoningAccounting = 'within-output';
  if (reasoningMode === 'enabled') {
    const budgetName = `${prefix}_REASONING_BUDGET_TOKENS`;
    const maxReasoningName = `${prefix}_MAX_REASONING_TOKENS`;
    const accountingName = `${prefix}_REASONING_ACCOUNTING`;
    const rawBudget = env[budgetName]?.trim();
    const rawMaxReasoning = env[maxReasoningName]?.trim();
    const rawAccounting = env[accountingName];
    if (!rawBudget || !rawMaxReasoning || !rawAccounting) {
      throw new AIError(
        `Reasoning habilitado exige ${budgetName}, ${maxReasoningName} e ${accountingName}.`,
        undefined,
        {
          code: 'context_budget_unverified',
          retryable: false,
        },
      );
    }
    reasoningBudget = parsePositiveInteger(rawBudget, 0, budgetName);
    const maxReasoning = parsePositiveInteger(
      rawMaxReasoning,
      0,
      maxReasoningName,
    );
    if (reasoningBudget > maxReasoning) {
      throw new AIError(
        `${budgetName} excede o limite verificado ${maxReasoning}.`,
        undefined,
        {
          code: 'invalid_context_budget',
          retryable: false,
        },
      );
    }
    if (rawAccounting !== 'within-output' && rawAccounting !== 'additional') {
      throw new AIError(
        `${accountingName} deve ser within-output ou additional.`,
        undefined,
        {
          code: 'invalid_configuration',
          retryable: false,
        },
      );
    }
    reasoningAccounting = rawAccounting;
    if (reasoningAccounting === 'within-output') {
      reasoningBudget = Math.min(reasoningBudget, requestedOutputTokens);
    }
  } else if ((env[`${prefix}_REASONING_BUDGET_TOKENS`] ?? '0') !== '0') {
    throw new AIError(
      `Reasoning desabilitado exige ${prefix}_REASONING_BUDGET_TOKENS=0 ou ausente.`,
      undefined,
      {
        code: 'invalid_context_budget',
        retryable: false,
      },
    );
  }

  const reservedGenerationTokens =
    requestedOutputTokens +
    (reasoningMode === 'enabled' && reasoningAccounting === 'additional'
      ? reasoningBudget
      : 0);
  if (
    maxInput +
      maxOutput +
      (reasoningMode === 'enabled' && reasoningAccounting === 'additional'
        ? reasoningBudget
        : 0) >
    contextWindow
  ) {
    throw new AIError(
      `Limites de ${prefix} excedem a janela de contexto configurada.`,
      undefined,
      {
        code: 'invalid_context_budget',
        retryable: false,
      },
    );
  }
  if (requestedOutputTokens > maxOutput) {
    throw new AIError(
      `A reserva de saída (${requestedOutputTokens}) excede ${maxOutput} para ${prefix}.`,
      undefined,
      {
        code: 'invalid_context_budget',
        retryable: false,
      },
    );
  }

  // A estratégia conta cada byte UTF-8 do conteúdo e papel como um token
  // máximo e soma overhead de template medido/verificado para esse deployment.
  // Se tokenizer ou overhead não forem comprovados, a configuração falha acima.
  const payloadBytes = messages.reduce(
    (total, message) =>
      total +
      Buffer.byteLength(message.role, 'utf8') +
      Buffer.byteLength(message.content, 'utf8'),
    0,
  );
  const inputUpperBound =
    payloadBytes +
    Buffer.byteLength(additionalInput, 'utf8') +
    fixedTemplateOverhead +
    messages.length * perMessageTemplateOverhead;
  if (
    inputUpperBound > maxInput ||
    inputUpperBound + reservedGenerationTokens > contextWindow
  ) {
    throw new AIError(
      `O limite superior verificado de ${prefix} não comporta o payload integral; o documento obrigatório não foi reduzido.`,
      undefined,
      { code: 'context_budget_exceeded', retryable: false },
    );
  }

  return {
    method: BYTE_UPPER_BOUND_METHOD,
    inputUpperBound,
    contextWindow,
    maxInput,
    maxOutput,
    reasoningMode,
    reasoningBudget,
    reasoningAccounting,
    reservedGenerationTokens,
  };
}
