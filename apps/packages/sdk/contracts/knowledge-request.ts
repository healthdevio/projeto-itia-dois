export interface KnowledgeRequest {
  /** Identificador de correlação do turno que originou a recuperação. */
  requestId?: string;

  /** Texto da consulta do usuário. */
  query: string;

  /** ID da base de conhecimento autorizada (resolvido pelo backend, nunca pelo frontend). */
  knowledgeBaseId?: string;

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
