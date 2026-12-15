export { ChatOmniaClient } from './chat-omnia-client.js';
export { ChatOmniaStreamClient } from './stream-client.js';
export type {
  ChatOmniaStreamEvent,
  SseConnectionOpened,
  SseMessageCorrelation,
  StreamMessageOptions,
  StreamMessageResult,
  StreamRequest,
} from './sse-contracts.js';
export type { ChatOmniaClientConfig } from '../config/client-config.js';
export { ChatOmniaError } from '../errors/sdk-error.js';
export type { ChatOmniaErrorCode } from '../errors/sdk-error.js';
export {
  CHAT_CONFIG_LANGUAGES,
  CHAT_CONFIG_RESPONSE_LENGTHS,
  CHAT_CONFIG_TONES,
  CONVERSATION_STATES,
  MESSAGE_ROLES,
} from '../contracts.js';
export type {
  ChatConfig,
  ChatConfigInput,
  ChatConfigLanguage,
  ChatConfigResponseLength,
  ChatConfigTone,
  ChatRequest,
  ChatResponse,
  Conversation,
  ConversationMessage,
  ConversationState,
  ConversationView,
  Message,
  MessageRole,
  Suggestion,
} from '../contracts.js';
