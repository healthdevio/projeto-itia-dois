import { and, eq, isNotNull, or, sql, type SQL } from 'drizzle-orm';
import { generateEmbedding } from '../embeddings/nvidia-embeddings.js';
import { db } from '../src/db/index.js';
import {
  knowledgeBases,
  knowledgeChunks,
  knowledgeBaseReleases,
  knowledgeDocuments,
} from '../src/db/schema.js';
import type { ResolvedKnowledgePublication } from '../../sdk/contracts/knowledge-request.js';

/** Dimensão dos embeddings gerados pelo modelo configurado da NVIDIA. */
export const EMBEDDING_DIMENSIONS = 2048;

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 100;

export interface SimilaritySearchFilters {
  /** Publicações ativas resolvidas e autorizadas pelo backend. Obrigatório. */
  publications: ResolvedKnowledgePublication[];
  /** Restringe a busca a um documento específico. */
  documentId?: string;
  /** Similaridade de cosseno mínima aceita, entre -1 e 1. */
  minSimilarity?: number;
}

export interface SearchByEmbeddingOptions extends SimilaritySearchFilters {
  /** Vetor da consulta, com exatamente 2048 dimensões. */
  embedding: number[];
  /** Quantidade máxima de chunks retornados. Padrão: 5; máximo: 100. */
  limit?: number;
}

export interface SearchByTextOptions extends SimilaritySearchFilters {
  /** Quantidade máxima de chunks retornados. Padrão: 5; máximo: 100. */
  limit?: number;
}

export interface SimilarChunk {
  chunkId: string;
  documentId: string;
  knowledgeBaseId: string;
  chunkIndex: number;
  content: string;
  metadata: unknown;
  documentTitle: string;
  documentSource: string | null;
  knowledgeBaseName: string;
  /** Distância de cosseno retornada pelo pgvector (0 = idêntico). */
  distance: number;
  /** Similaridade de cosseno: `1 - distance`. */
  similarity: number;
}

export class ActiveKnowledgeSnapshotExpiredError extends Error {
  constructor() {
    super(
      'A publicação resolvida deixou de estar ativa antes do início da recuperação.',
    );
    this.name = 'ActiveKnowledgeSnapshotExpiredError';
  }
}

// O cast para halfvec precisa casar com o índice HNSW (migration 0008).
function cosineDistance(embedding: number[]): SQL<number> {
  const halfvecType = sql.raw(`halfvec(${EMBEDDING_DIMENSIONS})`);

  return sql<number>`(
    ${knowledgeChunks.embedding}::${halfvecType}
    <=>
    ${JSON.stringify(embedding)}::${halfvecType}
  )`;
}

function validateEmbedding(embedding: number[]): void {
  if (!Array.isArray(embedding) || embedding.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `O embedding deve ter exatamente ${EMBEDDING_DIMENSIONS} dimensões.`,
    );
  }

  if (
    !embedding.every(
      (value) => typeof value === 'number' && Number.isFinite(value),
    )
  ) {
    throw new Error('O embedding contém valores numéricos inválidos.');
  }
}

function normalizeLimit(limit: number | undefined): number {
  const value = limit ?? DEFAULT_LIMIT;

  if (!Number.isInteger(value) || value < 1 || value > MAX_LIMIT) {
    throw new Error(`O limite deve ser um inteiro entre 1 e ${MAX_LIMIT}.`);
  }

  return value;
}

function normalizeMinSimilarity(
  minSimilarity: number | undefined,
): number | undefined {
  if (minSimilarity === undefined) {
    return undefined;
  }

  if (
    !Number.isFinite(minSimilarity) ||
    minSimilarity < -1 ||
    minSimilarity > 1
  ) {
    throw new Error('A similaridade mínima deve estar entre -1 e 1.');
  }

  return minSimilarity;
}

export async function searchSimilarChunksByEmbedding(
  options: SearchByEmbeddingOptions,
): Promise<SimilarChunk[]> {
  validatePublications(options.publications);
  validateEmbedding(options.embedding);

  const limit = normalizeLimit(options.limit);
  const minSimilarity = normalizeMinSimilarity(options.minSimilarity);

  const distance = cosineDistance(options.embedding);

  const publicationConditions = options.publications.map((publication) =>
    and(
      eq(knowledgeDocuments.knowledgeBaseId, publication.knowledgeBaseId),
      eq(knowledgeDocuments.releaseId, publication.releaseId),
      eq(knowledgeBaseReleases.status, 'published'),
      eq(knowledgeBases.scope, publication.scope),
      publication.scope === 'global'
        ? sql`${knowledgeBases.hostId} IS NULL`
        : eq(knowledgeBases.hostId, publication.hostId!),
      sql`${knowledgeDocuments.role} IS DISTINCT FROM 'mandatory_global_guidance'`,
    ),
  );
  const conditions: SQL[] = [
    isNotNull(knowledgeChunks.embedding),
    or(...publicationConditions)!,
  ];

  if (options.documentId) {
    conditions.push(eq(knowledgeChunks.documentId, options.documentId));
  }

  if (minSimilarity !== undefined) {
    conditions.push(sql`(1 - ${distance}) >= ${minSimilarity}`);
  }

  const rows = await db.transaction(async (tx) => {
    // Hold shared row locks for the exact releases throughout vector retrieval.
    // A publisher takes an update lock before changing the active release, so it
    // waits for queries already using this publication to finish.
    for (const publication of [...options.publications].sort((a, b) =>
      a.releaseId.localeCompare(b.releaseId),
    )) {
      const active = await tx.execute(sql`
        SELECT id FROM knowledge_base_releases
        WHERE id = ${publication.releaseId}
          AND knowledge_base_id = ${publication.knowledgeBaseId}
          AND status = 'published'
        FOR SHARE
      `);
      if (active.rows.length !== 1)
        throw new ActiveKnowledgeSnapshotExpiredError();
    }
    return tx
      .select({
        chunkId: knowledgeChunks.id,
        documentId: knowledgeChunks.documentId,
        knowledgeBaseId: knowledgeDocuments.knowledgeBaseId,
        chunkIndex: knowledgeChunks.chunkIndex,
        content: knowledgeChunks.content,
        metadata: knowledgeChunks.metadata,
        documentTitle: knowledgeDocuments.title,
        documentSource: knowledgeDocuments.source,
        knowledgeBaseName: knowledgeBases.name,
        distance,
      })
      .from(knowledgeChunks)
      .innerJoin(
        knowledgeDocuments,
        eq(knowledgeChunks.documentId, knowledgeDocuments.id),
      )
      .innerJoin(
        knowledgeBases,
        eq(knowledgeDocuments.knowledgeBaseId, knowledgeBases.id),
      )
      .innerJoin(
        knowledgeBaseReleases,
        eq(knowledgeDocuments.releaseId, knowledgeBaseReleases.id),
      )
      .where(and(...conditions))
      .orderBy(distance)
      .limit(limit);
  });

  return rows.map((row) => ({
    ...row,
    similarity: 1 - row.distance,
  }));
}

function validatePublications(
  publications: ResolvedKnowledgePublication[] | undefined,
): asserts publications is ResolvedKnowledgePublication[] {
  if (!Array.isArray(publications) || publications.length === 0) {
    throw new Error(
      'A recuperação exige publicações autorizadas resolvidas pelo backend.',
    );
  }
  const seen = new Set<string>();
  const seenBases = new Set<string>();
  let globalCount = 0;
  let hostCount = 0;
  for (const publication of publications) {
    if (
      !publication ||
      !/^[0-9a-f-]{36}$/i.test(publication.knowledgeBaseId) ||
      !/^[0-9a-f-]{36}$/i.test(publication.releaseId) ||
      (publication.scope !== 'global' && publication.scope !== 'host') ||
      (publication.scope === 'global' && publication.hostId !== null) ||
      (publication.scope === 'host' && !publication.hostId?.trim())
    ) {
      throw new Error(
        'A publicação resolvida contém filtros de segurança inválidos.',
      );
    }
    const key = `${publication.knowledgeBaseId}:${publication.releaseId}`;
    if (seen.has(key))
      throw new Error('Publicação duplicada na autorização da busca.');
    if (seenBases.has(publication.knowledgeBaseId))
      throw new Error(
        'Uma base só pode contribuir com uma publicação por consulta.',
      );
    seen.add(key);
    seenBases.add(publication.knowledgeBaseId);
    if (publication.scope === 'global') globalCount += 1;
    else hostCount += 1;
  }
  if (globalCount !== 1 || hostCount > 1) {
    throw new Error(
      'A recuperação exige exatamente uma publicação Global e no máximo uma publicação do hospedeiro autorizado.',
    );
  }
}

// Ponto de entrada recomendado para a IA.
export async function searchSimilarChunksByText(
  query: string,
  options: SearchByTextOptions,
): Promise<SimilarChunk[]> {
  if (!query.trim()) {
    throw new Error('A consulta de busca não pode estar vazia.');
  }

  const embedding = await generateEmbedding(query, 'query');

  return searchSimilarChunksByEmbedding({ ...options, embedding });
}
