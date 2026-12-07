export const CHAT_CONFIG_LANGUAGES = ['pt-BR', 'en-US'] as const;
export type ChatConfigLanguage = (typeof CHAT_CONFIG_LANGUAGES)[number];

export const CHAT_CONFIG_TONES = ['formal', 'neutral', 'informal'] as const;
export type ChatConfigTone = (typeof CHAT_CONFIG_TONES)[number];

export const CHAT_CONFIG_RESPONSE_LENGTHS = [
  'short',
  'standard',
  'detailed',
] as const;
export type ChatConfigResponseLength =
  (typeof CHAT_CONFIG_RESPONSE_LENGTHS)[number];

export interface ChatConfig {
  language: ChatConfigLanguage;
  tone: ChatConfigTone;
  response_length: ChatConfigResponseLength;
}

export type ChatConfigInput = Partial<ChatConfig>;

export interface Message {
  message_id: string;
  message: string;
  date?: string;
  metadata?: string;
  origin: string;
}

export interface Suggestion {
  suggestion_id: string;
  text: string;
}

export const CONVERSATION_STATES = [
  'idle',
  'streaming',
  'success',
  'error',
] as const;
export type ConversationState = (typeof CONVERSATION_STATES)[number];

export const MESSAGE_ROLES = ['user', 'assistant'] as const;
export type MessageRole = (typeof MESSAGE_ROLES)[number];

export interface ConversationMessage extends Message {
  role: MessageRole;
}

export interface Conversation {
  id: string;
  state: ConversationState;
  messages: ConversationMessage[];
  created_at: string;
  updated_at: string;
}

export interface ConversationView {
  id: string;
  state: ConversationState;
  messages: ConversationMessage[];
  active_conversation: Conversation;
  history: Conversation[];
}

export interface ChatRequest extends Message {
  request_id: string;
  conversation_id?: string;
  config?: ChatConfigInput;
}

export interface ChatResponse {
  request_id: string;
  conversation_id: string;
  message_id: string;
  ai_response: string;
  state: ConversationState;
  suggestions: Suggestion[];
  config: ChatConfig;
}
