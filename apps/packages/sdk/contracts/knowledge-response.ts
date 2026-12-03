export interface KnowledgeSource {
  rank: number;
  chunkId: string;
  documentId: string;
  knowledgeBaseId: string;
  knowledgeBaseName: string;
  documentTitle: string;
  documentSource: string | null;
  chunkIndex: number;
  similarity: number;
  content: string;
  chars: number;
  truncated: boolean;
}

export interface KnowledgeStats {
  candidates: number;
  included: number;
  skipped: number;
  truncated: boolean;
  maxContextChars: number;
  contextChars: number;
}

export interface KnowledgeResponse {
  /** Texto pronto para ser injetado no prompt da IA; vazio se nada foi encontrado. */
  context: string;

  /** Fontes usadas, na ordem em que aparecem no contexto. */
  sources: KnowledgeSource[];

  /** Estatísticas da recuperação e montagem. */
  stats: KnowledgeStats;
}
