import { z } from 'zod';
import { MESSAGE_ROLES } from '../../../packages/sdk/src/contracts.js';
import type {
  Conversation,
  ConversationMessage,
  ConversationView,
  MessageRole,
} from '../../../packages/sdk/src/contracts.js';
import { messageSchema } from './message.js';
import { conversationStateSchema } from './conversation-state.js';

export { conversationStateSchema } from './conversation-state.js';
export type { ConversationState } from './conversation-state.js';

export { MESSAGE_ROLES };
export type {
  Conversation,
  ConversationMessage,
  ConversationView,
  MessageRole,
};

export const messageRoleSchema = z.enum(MESSAGE_ROLES, {
  message: `role deve ser um de: ${MESSAGE_ROLES.join(', ')}`,
});

export const conversationMessageSchema = messageSchema.extend({
  role: messageRoleSchema,
});

export const conversationSchema = z.object({
  id: z.string().trim().min(1, 'id é obrigatório'),
  state: conversationStateSchema,
  messages: z.array(conversationMessageSchema),
  created_at: z.string().trim().min(1, 'created_at é obrigatório'),
  updated_at: z.string().trim().min(1, 'updated_at é obrigatório'),
});

export const conversationViewSchema = z.object({
  id: z.string().trim().min(1, 'id é obrigatório'),
  state: conversationStateSchema,
  messages: z.array(conversationMessageSchema),
  active_conversation: conversationSchema,
  history: z.array(conversationSchema),
});
