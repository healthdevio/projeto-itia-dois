import type { Suggestion } from '../../../chat-back/src/models/suggestion.js';
import type { KnowledgeSource, KnowledgeStats } from './knowledge-response.js';
import type {
  CapabilityDecision,
  KnowledgeInterpretation,
  ResolutionAssessment,
  ResolutionControl,
  ToolInterpretation,
  UserNeed,
  KnowledgeRetrievalOutcome,
  ToolCallRequest,
} from './resolution.js';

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

  /** Necessidade estruturada que orientou o processamento. */
  need?: UserNeed;
  /** Capacidade selecionada para esta etapa. */
  decision?: CapabilityDecision;
  /** Resultado interpretado da recuperação correlacionada. */
  knowledgeInterpretation?: KnowledgeInterpretation;
  /** Estado da recuperação, correlacionado à mensagem que a solicitou. */
  knowledgeRetrieval?: KnowledgeRetrievalOutcome;
  /** Resultados de ferramentas correlacionados e interpretados. */
  toolInterpretations?: ToolInterpretation[];
  /** Pedido a ser encaminhado ao adaptador de Tools; não implica execução. */
  toolCall?: ToolCallRequest;
  /** Avaliação de suficiência do resultado atual. */
  resolution?: ResolutionAssessment;
  /** Continuação limitada do ciclo de resolução. */
  continuation?: ResolutionControl;
}
