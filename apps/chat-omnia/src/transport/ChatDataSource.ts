import type {
  ChatRequest,
  ChatResponse,
  Conversation,
  ConversationView,
  SseMessageEvent,
  Suggestion,
} from '../types/chat-contracts';

export interface ChatDataSource {
  getSuggestions(): Promise<Suggestion[]>;
  getHistory(): Promise<Conversation[]>;
  getCurrentConversation(): Promise<ConversationView>;
  /**
   * Inicia uma nova conversa e devolve a Conversation retornada pelo Back-end.
   * A implementação REST deve chamar `POST /api/conversations/rotate`, sem
   * payload, e desembrulhar o envelope `ApiResponse<Conversation>`.
   */
  startNewConversation(): Promise<Conversation>;
  sendMessage(
    request: ChatRequest,
    signal?: AbortSignal,
  ): Promise<ChatResponse>;
  sendMessageStreaming(
    request: ChatRequest,
    onEvent: (event: SseMessageEvent) => void,
    signal?: AbortSignal,
  ): Promise<ChatResponse>;
}
