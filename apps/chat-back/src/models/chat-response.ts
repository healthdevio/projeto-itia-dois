import { z } from 'zod';
import type { ChatResponse } from '../../../packages/sdk/src/contracts.js';
import { chatConfigSchema } from './chat-config.js';
import {
  validateContract,
  type ContractValidationIssue,
} from './contract-validation.js';
import { conversationStateSchema } from './conversation.js';
import { suggestionsListSchema } from './suggestion.js';

export type { ChatResponse } from '../../../packages/sdk/src/contracts.js';

export const chatResponseSchema = z.object({
  request_id: z.string().trim().min(1, 'request_id é obrigatório'),
  conversation_id: z.string().trim().min(1, 'conversation_id é obrigatório'),
  message_id: z.string().trim().min(1, 'message_id é obrigatório'),
  ai_response: z.string(),
  state: conversationStateSchema,
  suggestions: suggestionsListSchema,
  config: chatConfigSchema,
});

export type ValidateChatResponseResult =
  | { ok: true; data: ChatResponse }
  | { ok: false; error: string; issues: ContractValidationIssue[] };

export function validateChatResponse(
  value: unknown,
): ValidateChatResponseResult {
  const result = validateContract(chatResponseSchema, value, 'ChatResponse');
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: result.data as unknown as ChatResponse,
  };
}
