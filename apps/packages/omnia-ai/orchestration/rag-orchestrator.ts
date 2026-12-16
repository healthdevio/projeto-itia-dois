import { createHash } from 'node:crypto';
import type {
  KnowledgeRequest,
  KnowledgeResponse,
  KnowledgeSource,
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
    if (!request.query?.trim()) {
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
    if (
      !Array.isArray(request.publications) ||
      request.publications.length === 0
    ) {
      throw new Error(
        'A recuperação exige publicações autorizadas resolvidas pelo backend.',
      );
    }
    const globalPublication = request.publications.filter(
      (publication) => publication.scope === 'global',
    );
    const guidance = request.mandatoryGuidance;
    if (
      globalPublication.length !== 1 ||
      !guidance ||
      guidance.releaseId !== globalPublication[0]?.releaseId ||
      guidance.sourceKey !== 'omnia/global/core-guidance' ||
      createHash('sha256')
        .update(Buffer.from(guidance.content, 'utf8'))
        .digest('hex') !== guidance.contentHash
    ) {
      throw new Error(
        'A orientação obrigatória não corresponde à publicação Global autorizada.',
      );
    }

    const { retrieveRagContext } = await import('../../knowledge/rag/index.js');
    const result: unknown = await retrieveRagContext(request.query, {
      publications: request.publications,
      documentId: request.documentId,
      minSimilarity: request.minSimilarity,
      limit: request.limit,
    });

    if (!isKnowledgeResponse(result)) {
      throw new InvalidKnowledgeResponseError();
    }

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

export class InvalidKnowledgeResponseError extends Error {
  constructor() {
    super('A camada de conhecimento retornou uma resposta inválida.');
    this.name = 'InvalidKnowledgeResponseError';
  }
}

function isKnowledgeResponse(value: unknown): value is {
  context: string;
  sources: KnowledgeSource[];
  stats: KnowledgeResponse['stats'];
} {
  if (!value || typeof value !== 'object') return false;
  const response = value as Record<string, unknown>;
  if (
    typeof response.context !== 'string' ||
    !Array.isArray(response.sources)
  ) {
    return false;
  }
  if (!response.stats || typeof response.stats !== 'object') return false;
  const stats = response.stats as Record<string, unknown>;
  const counters = [
    'candidates',
    'included',
    'skipped',
    'maxContextChars',
    'contextChars',
  ];
  if (
    !counters.every((key) => Number.isFinite(stats[key])) ||
    typeof stats.truncated !== 'boolean'
  ) {
    return false;
  }
  return response.sources.every((source) => {
    if (!source || typeof source !== 'object') return false;
    const item = source as Record<string, unknown>;
    return (
      Number.isFinite(item.rank) &&
      typeof item.chunkId === 'string' &&
      typeof item.documentId === 'string' &&
      typeof item.knowledgeBaseId === 'string' &&
      typeof item.knowledgeBaseName === 'string' &&
      typeof item.documentTitle === 'string' &&
      (typeof item.documentSource === 'string' ||
        item.documentSource === null) &&
      Number.isFinite(item.chunkIndex) &&
      Number.isFinite(item.similarity) &&
      typeof item.content === 'string' &&
      Number.isFinite(item.chars) &&
      typeof item.truncated === 'boolean'
    );
  });
}
