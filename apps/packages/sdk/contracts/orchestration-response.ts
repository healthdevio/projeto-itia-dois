import type { Suggestion } from '../../../chat-back/src/models/suggestion.js';
import type { KnowledgeSource, KnowledgeStats } from './knowledge-response.js';

export interface AIOrchestrationResponse {
  /** Texto de resposta gerado pelo provedor de IA. */
  response: string;

  /** Sugestões devolvidas após a resposta. */
  suggestions: Suggestion[];

  /**
   * Contexto completo montado pelo Knowledge, pronto para ser injetado no
   * prompt. Vazio quando nenhum trecho relevante foi recuperado.
   */
  knowledgeContext?: string;

  /** Fontes de conhecimento utilizadas, quando houver. */
  knowledgeSources?: KnowledgeSource[];

  /** Estatísticas da recuperação de conhecimento. */
  knowledgeStats?: KnowledgeStats;
}
