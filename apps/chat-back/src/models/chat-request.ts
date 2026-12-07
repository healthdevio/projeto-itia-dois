import { z } from 'zod';
import type { ChatRequest } from '../../../packages/sdk/src/contracts.js';
import {
  chatConfigInputSchema,
  DEFAULT_CHAT_CONFIG,
  type ChatConfig,
} from './chat-config.js';
import {
  validateContract,
  type ContractValidationIssue,
} from './contract-validation.js';
import { messageSchema } from './message.js';

export type { ChatRequest } from '../../../packages/sdk/src/contracts.js';

export const chatRequestSchema = messageSchema.extend({
  request_id: z
    .string()
    .transform((value) =>
      value
        .replace(/\r\n|\r|\n/g, ' ')
        // eslint-disable-next-line no-control-regex -- remove controles de request_id não confiáveis
        .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ')
        .trim(),
    )
    .pipe(z.string().min(1, 'request_id é obrigatório')),
  conversation_id: z
    .string()
    .trim()
    .min(1, 'conversation_id não pode ser vazio')
    .optional(),
  config: chatConfigInputSchema.optional(),
});

export type ValidatedChatRequest = Omit<ChatRequest, 'config'> & {
  config: ChatConfig;
};

export type ValidateChatRequestResult =
  | { ok: true; data: ValidatedChatRequest }
  | { ok: false; error: string; issues: ContractValidationIssue[] };

export function validateChatRequest(value: unknown): ValidateChatRequestResult {
  const result = validateContract(chatRequestSchema, value, 'ChatRequest');
  if (!result.ok) {
    return result;
  }

  const parsed = result.data as unknown as ChatRequest;
  const normalizedConfig: ChatConfig = {
    ...DEFAULT_CHAT_CONFIG,
    ...parsed.config,
  };

  return {
    ok: true,
    data: {
      ...parsed,
      config: normalizedConfig,
    },
  };
}
