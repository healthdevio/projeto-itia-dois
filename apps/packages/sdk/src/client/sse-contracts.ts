import type { ChatConfig, ChatRequest, Suggestion } from '../contracts.js';

export interface SseConnectionOpened {
  connectionId: string;
  requestId?: string;
}

export interface SseMessageCorrelation {
  request_id: string;
  conversation_id: string;
  message_id: string;
}

export type ChatOmniaStreamEvent =
  | {
      event: 'message.started';
      data: SseMessageCorrelation & { state: 'streaming' };
    }
  | { event: 'message.delta'; data: SseMessageCorrelation & { delta: string } }
  | {
      event: 'message.completed';
      data: SseMessageCorrelation & {
        state: 'success';
        suggestions: Suggestion[];
        config: ChatConfig;
      };
    }
  | {
      event: 'message.error';
      data: SseMessageCorrelation & { state: 'error'; error: string };
    };

export interface StreamMessageResult {
  request_id: string;
  conversation_id: string;
  message_id: string;
  ai_response: string;
  state: 'success';
  suggestions: Suggestion[];
  config: ChatConfig;
}

export interface StreamMessageOptions {
  signal?: AbortSignal;
  onEvent?: (event: ChatOmniaStreamEvent) => void;
}

export type StreamRequest = ChatRequest;
