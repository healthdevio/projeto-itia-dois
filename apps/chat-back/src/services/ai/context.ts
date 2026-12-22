import type { ChatContext } from '../../models/chat-context.js';
import type { ResolvedMandatoryGuidance } from '../../../../packages/sdk/contracts/knowledge-request.js';
import type { ToolResult } from '../../../../packages/sdk/contracts/resolution.js';
import type { AgentConfigValues } from '../../../../packages/sdk/src/agent-config.js';
import type {
  ConversationMessage,
  ConversationState,
} from '../../models/conversation.js';
export interface AIContext {
  conversation_id: string;
  state: ConversationState;
  previous_messages: ConversationMessage[];
  history_ids: string[];
  max_context_messages: number;
  /** Contexto já validado e limitado, recebido do Host. */
  host_context?: ChatContext;
  relevant_memories?: RelevantMemory[];
  /** Contexto recuperado do Knowledge (já processado pela Omnia IA). */
  knowledge_context?: string;
  /** Markdown obrigatório integral, vinculado à publicação do turno. */
  mandatory_guidance?: ResolvedMandatoryGuidance;
  /** Resultado limitado e correlacionado devolvido pelo Host neste turno. */
  tool_results?: ToolResult[];
  /** Configuração editorial persistida para o agente/Host deste turno. */
  agent_config?: AgentConfigValues;
}
export interface RelevantMemory {
  id: string;
  content: string;
  category: string;
  importance: number;
  context: string | null;
  updatedAt: string;
}
export const DEFAULT_CONTEXT_WINDOW = 20;
export function buildContext(
  conversationId: string,
  state: ConversationState,
  messages: ConversationMessage[],
  historyIds: string[],
  maxContextMessages = DEFAULT_CONTEXT_WINDOW,
): AIContext {
  return {
    conversation_id: conversationId,
    state,
    previous_messages: messages.slice(-maxContextMessages),
    // Cópia: o contexto é entregue ao provider e registrado no log.
    history_ids: [...historyIds],
    max_context_messages: maxContextMessages,
  };
}

/**
 * Anexa o contexto do Host sem alterar o contexto da conversa original.
 * Quando a integração está desligada ou não devolve contexto, nada muda.
 */
export function withHostContext(
  context: AIContext,
  hostContext: ChatContext | undefined,
): AIContext {
  if (!hostContext) return context;
  return { ...context, host_context: hostContext };
}
