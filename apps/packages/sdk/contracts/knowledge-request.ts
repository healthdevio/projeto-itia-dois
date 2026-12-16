export interface KnowledgeRequest {
  /** Identificador de correlação do turno que originou a recuperação. */
  requestId?: string;

  /** Texto da consulta do usuário. */
  query: string;

  /** Publicações autorizadas e resolvidas pelo backend para este turno. */
  publications: ResolvedKnowledgePublication[];

  /** Integral fonte da Base Global carregada da mesma publicação do turno. */
  mandatoryGuidance: ResolvedMandatoryGuidance;

  /** Identificador do usuário autenticado. */
  userId: string;

  /** Identificador do tenant/organização, quando disponível. */
  tenantId?: string;

  /** Quantidade máxima de chunks recuperados. Padrão: 5; máximo: 100. */
  limit?: number;

  /** Similaridade de cosseno mínima aceita, entre -1 e 1. */
  minSimilarity?: number;

  /** ID do documento, quando a busca deve ser restrita a um documento específico. */
  documentId?: string;
}

export interface ResolvedMandatoryGuidance {
  releaseId: string;
  sourceKey: 'omnia/global/core-guidance';
  sourceVersion: string;
  contentHash: string;
  content: string;
}

/** Seleção fechada de uma publicação ativa. Nunca aceitar campos equivalentes do cliente. */
export interface ResolvedKnowledgePublication {
  knowledgeBaseId: string;
  releaseId: string;
  scope: 'global' | 'host';
  hostId: string | null;
}
