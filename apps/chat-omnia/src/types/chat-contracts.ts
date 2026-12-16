export const CONVERSATION_STATES = [
  'idle',
  'streaming',
  'success',
  'error',
] as const;

export type ConversationState = (typeof CONVERSATION_STATES)[number];
export type ChatViewState = ConversationState | 'greeting' | 'cancelled';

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

export interface Suggestion {
  suggestion_id: string;
  text: string;
}

export interface Message {
  message_id: string;
  message: string;
  date?: string;
  metadata?: string;
  origin: string;
}

export interface ConversationMessage extends Message {
  role: 'user' | 'assistant';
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

export interface ChatRequest {
  request_id: string; // ID único desta requisição para rastreio (X-Request-Id).
  conversation_id?: string; // ID opcional da conversa alvo.
  message_id: string; // ID único da mensagem do usuário.
  message: string; // Texto digitado pelo usuário.
  date?: string; // Data/hora opcional da mensagem em ISO.
  metadata?: string; // Metadados opcionais em string.
  origin: string; // Origem do envio (no widget, 'frontend').
  config?: ChatConfigInput; // Preferências opcionais de idioma, tom e tamanho.
}

export interface ChatResponse {
  request_id: string; // Mesmo request_id enviado na requisição.
  conversation_id: string; // ID da conversa onde a mensagem foi gravada.
  message_id: string; // ID da mensagem processada.
  ai_response: string; // Texto de resposta gerado pela IA.
  state: ConversationState; // Estado final da conversa após o processamento.
  suggestions: Suggestion[]; // Novas sugestões devolvidas após a resposta.
  config: ChatConfig; // Configuração efetivamente aplicada pelo Back-end.
}

export type SseMessageEvent =
  | {
      event: 'message.started';
      data: {
        request_id: string;
        conversation_id: string;
        message_id: string;
        state: 'streaming';
      };
    }
  | {
      event: 'message.delta';
      data: {
        request_id: string;
        conversation_id: string;
        message_id: string;
        delta: string;
      };
    }
  | {
      event: 'message.completed';
      data: {
        request_id: string;
        conversation_id: string;
        message_id: string;
        state: 'success';
        suggestions: Suggestion[];
        config: ChatConfig;
      };
    }
  | {
      event: 'message.error';
      data: {
        request_id: string;
        conversation_id: string;
        message_id: string;
        state: 'error';
        error: string;
      };
    };

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface SuggestionsData {
  suggestions: Suggestion[];
}
