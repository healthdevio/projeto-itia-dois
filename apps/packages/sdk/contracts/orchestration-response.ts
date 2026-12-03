import type { Suggestion } from '../../../chat-back/src/models/suggestion.js';

export interface AIOrchestrationResponse {
  /** Texto de resposta gerado pelo provedor de IA. */
  response: string;

  /** Sugestões devolvidas após a resposta. */
  suggestions: Suggestion[];

  /** Fontes de conhecimento utilizadas, quando houver. */
  knowledgeSources?: Array<{
    rank: number;
    documentTitle: string;
    documentSource: string | null;
    similarity: number;
    content: string;
  }>;

  /** Estatísticas da recuperação de conhecimento. */
  knowledgeStats?: {
    candidates: number;
    included: number;
    skipped: number;
    truncated: boolean;
  };
}
