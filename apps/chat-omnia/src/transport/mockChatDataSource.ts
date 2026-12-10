import type {
  ChatConfig,
  ChatRequest,
  ChatResponse,
  Conversation,
  ConversationView,
  Suggestion,
} from '../types/chat-contracts';
import type { ChatDataSource } from './ChatDataSource';

const defaultConfig: ChatConfig = {
  language: 'pt-BR',
  tone: 'neutral',
  response_length: 'standard',
};

const suggestions: Suggestion[] = [
  { suggestion_id: 'sg-1', text: 'Ver meus detalhes' },
  { suggestion_id: 'sg-2', text: 'Falar com o suporte' },
  { suggestion_id: 'sg-3', text: 'Reagendar consulta' },
];

const history: Conversation[] = [
  {
    id: 'conversa-anterior-2',
    state: 'success',
    messages: [
      {
        message_id: 'msg-21',
        message: 'Olá, preciso de ajuda com meu pedido.',
        date: '2026-11-22T10:12:00.000Z',
        origin: 'frontend',
        role: 'user',
      },
      {
        message_id: 'msg-22',
        message: 'Claro. Qual é o número do pedido?',
        date: '2026-11-22T10:12:04.000Z',
        origin: 'ai',
        role: 'assistant',
      },
    ],
    created_at: '2026-11-22T10:12:00.000Z',
    updated_at: '2026-11-22T10:12:04.000Z',
  },
  {
    id: 'conversa-anterior-1',
    state: 'idle',
    messages: [
      {
        message_id: 'msg-11',
        message: 'Obrigado!',
        date: '2026-11-20T15:40:00.000Z',
        origin: 'frontend',
        role: 'user',
      },
    ],
    created_at: '2026-11-20T15:39:50.000Z',
    updated_at: '2026-11-20T15:40:00.000Z',
  },
];

let proximaConversaMock = 1;

function cloneConversation(conversation: Conversation): Conversation {
  return {
    ...conversation,
    messages: conversation.messages.map((message) => ({ ...message })),
  };
}

export const mockChatDataSource: ChatDataSource = {
  async getSuggestions() {
    return suggestions.map((suggestion) => ({ ...suggestion }));
  },
  async addSuggestions(nextSuggestions) {
    suggestions.push(...nextSuggestions.map((item) => ({ ...item })));
    return suggestions.map((suggestion) => ({ ...suggestion }));
  },
  async clearSuggestions() {
    const count = suggestions.length;
    suggestions.splice(0, suggestions.length);
    return count;
  },
  async getHistory() {
    return history.map(cloneConversation);
  },

  async getCurrentConversation(): Promise<ConversationView> {
    const agora = new Date().toISOString();
    const activeConversation: Conversation = {
      id: 'conversa-ativa-mock',
      state: 'idle',
      messages: [],
      created_at: agora,
      updated_at: agora,
    };
    return {
      id: activeConversation.id, // Espelha o ID da conversa ativa.
      state: activeConversation.state, // Espelha o estado da conversa ativa.
      messages: activeConversation.messages, // Espelha as mensagens da conversa ativa.
      active_conversation: activeConversation, // Objeto completo da conversa ativa.
      history: history.map(cloneConversation), // Lista clonada do histórico.
    };
  },

  async startNewConversation() {
    /**
     * SIMULAÇÃO LOCAL: este adaptador não conversa com o Back-end. O identificador
     * e os dados abaixo são apenas fixtures de teste — não representam uma
     * Conversation criada ou confirmada pelo servidor. A implementação REST
     * substitui este método por `POST /api/conversations/rotate`.
     */
    const agora = new Date().toISOString();
    return {
      id: `conversa-nova-mock-${proximaConversaMock++}`,
      state: 'idle',
      messages: [],
      created_at: agora,
      updated_at: agora,
    };
  },
  async sendMessage(request: ChatRequest): Promise<ChatResponse> {
    return {
      request_id: request.request_id,
      conversation_id: request.conversation_id ?? 'conversa-ativa-mock',
      message_id: request.message_id,
      ai_response: 'Mensagem recebida.',
      state: 'success',
      suggestions: suggestions.map((suggestion) => ({ ...suggestion })),
      config: { ...defaultConfig, ...request.config },
    };
  },
  async sendMessageStreaming(request, onEvent, signal) {
    if (signal?.aborted) {
      throw new DOMException('Solicitação cancelada', 'AbortError');
    }
    const response: ChatResponse = {
      request_id: request.request_id,
      conversation_id: request.conversation_id ?? 'conversa-ativa-mock',
      message_id: request.message_id,
      ai_response: 'Mensagem recebida.',
      state: 'success',
      suggestions: suggestions.map((suggestion) => ({ ...suggestion })),
      config: { ...defaultConfig, ...request.config },
    };
    onEvent({
      event: 'message.started',
      data: {
        request_id: response.request_id,
        conversation_id: response.conversation_id,
        message_id: response.message_id,
        state: 'streaming',
      },
    });
    onEvent({
      event: 'message.delta',
      data: {
        request_id: response.request_id,
        conversation_id: response.conversation_id,
        message_id: response.message_id,
        delta: response.ai_response,
      },
    });
    onEvent({
      event: 'message.completed',
      data: {
        request_id: response.request_id,
        conversation_id: response.conversation_id,
        message_id: response.message_id,
        state: 'success',
        suggestions: response.suggestions,
        config: response.config,
      },
    });
    return response;
  },
};
