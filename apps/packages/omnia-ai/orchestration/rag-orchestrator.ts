import type {
  KnowledgeRequest,
  KnowledgeResponse,
} from '../../sdk/contracts/index.js';

/**
 * Orquestrador de RAG da Omnia IA.
 *
 * Recebe uma solicitação de recuperação de conhecimento, delega ao pacote
 * `knowledge` e devolve a resposta estruturada no contrato do SDK.
 *
 * Não gera a resposta final da IA: apenas recupera e monta o contexto.
 */
export class RagOrchestrator {
  async retrieve(request: KnowledgeRequest): Promise<KnowledgeResponse> {
    if (!request.query?.trim() || !request.knowledgeBaseId?.trim()) {
      return {
        context: '',
        sources: [],
        stats: {
          candidates: 0,
          included: 0,
          skipped: 0,
          truncated: false,
          maxContextChars: 0,
          contextChars: 0,
        },
      };
    }

    const { retrieveRagContext } = await import('../../knowledge/rag/index.js');
    const result = await retrieveRagContext(request.query, {
      knowledgeBaseId: request.knowledgeBaseId,
      documentId: request.documentId,
      minSimilarity: request.minSimilarity,
      limit: request.limit,
    });

    return {
      context: result.context,
      sources: result.sources.map((source: unknown) => {
        const s = source as {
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
        };
        return {
          rank: s.rank,
          chunkId: s.chunkId,
          documentId: s.documentId,
          knowledgeBaseId: s.knowledgeBaseId,
          knowledgeBaseName: s.knowledgeBaseName,
          documentTitle: s.documentTitle,
          documentSource: s.documentSource,
          chunkIndex: s.chunkIndex,
          similarity: s.similarity,
          content: s.content,
          chars: s.chars,
          truncated: s.truncated,
        };
      }),
      stats: {
        candidates: result.stats.candidates,
        included: result.stats.included,
        skipped: result.stats.skipped,
        truncated: result.stats.truncated,
        maxContextChars: result.stats.maxContextChars,
        contextChars: result.stats.contextChars,
      },
    };
  }
}
