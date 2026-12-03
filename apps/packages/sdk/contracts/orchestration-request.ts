import type { ChatConfig } from '../../../chat-back/src/models/chat-config.js';
import type { ChatContext } from '../../../chat-back/src/models/chat-context.js';
import type { Message } from '../../../chat-back/src/models/message.js';
import type { KnowledgeRequest } from './knowledge-request.js';

export interface AIOrchestrationRequest {
  /** Mensagem do usuário. */
  message: Message;

  /** ID da conversa ativa. */
  conversationId: string;

  /** Mensagens anteriores da conversa (já limitadas pelo window). */
  previousMessages: Array<{
    role: 'user' | 'assistant';
    content: string;
  }>;

  /** IDs de conversas históricas. */
  historyIds: string[];

  /** Configuração de chat (idioma, tom, tamanho da resposta). */
  config: ChatConfig;

  /** Contexto do Host (já validado pelo chat-back). */
  hostContext?: ChatContext;

  /** Memórias relevantes do usuário (já recuperadas pelo chat-back). */
  relevantMemories?: Array<{
    id: string;
    content: string;
    category: string;
    importance: number;
    context: string | null;
    updatedAt: string;
  }>;

  /** Solicitação opcional de recuperação de conhecimento. */
  knowledgeRequest?: KnowledgeRequest;

  /** Identificador do usuário autenticado. */
  userId: string;

  /** Identificador do tenant/organização, quando disponível. */
  tenantId?: string;

  /** Sinal de abort para cancelamento da requisição. */
  signal?: AbortSignal;
}
