import { and, eq, isNotNull, sql, type SQL } from 'drizzle-orm';
import { generateEmbedding } from '../embeddings/nvidia-embeddings.js';
import { db } from '../src/db/index.js';
import {
  knowledgeBases,
  knowledgeChunks,
  knowledgeDocuments,
} from '../src/db/schema.js';

/** Dimensão dos embeddings gerados pelo modelo configurado da NVIDIA. */
export const EMBEDDING_DIMENSIONS = 2048;

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 100;

export interface SimilaritySearchFilters {
  /** Restringe a busca a uma base de conhecimento. */
  knowledgeBaseId?: string;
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
  validateEmbedding(options.embedding);

  const limit = normalizeLimit(options.limit);
  const minSimilarity = normalizeMinSimilarity(options.minSimilarity);

  const distance = cosineDistance(options.embedding);

  const conditions: SQL[] = [isNotNull(knowledgeChunks.embedding)];

  if (options.knowledgeBaseId) {
    conditions.push(
      eq(knowledgeDocuments.knowledgeBaseId, options.knowledgeBaseId),
    );
  }

  if (options.documentId) {
    conditions.push(eq(knowledgeChunks.documentId, options.documentId));
  }

  if (minSimilarity !== undefined) {
    conditions.push(sql`(1 - ${distance}) >= ${minSimilarity}`);
  }

  const rows = await db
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
    .where(and(...conditions))
    .orderBy(distance)
    .limit(limit);

  return rows.map((row) => ({
    ...row,
    similarity: 1 - row.distance,
  }));
}

// Ponto de entrada recomendado para a IA.
export async function searchSimilarChunksByText(
  query: string,
  options: SearchByTextOptions = {},
): Promise<SimilarChunk[]> {
  if (!query.trim()) {
    throw new Error('A consulta de busca não pode estar vazia.');
  }

  const embedding = await generateEmbedding(query, 'query');

  return searchSimilarChunksByEmbedding({ ...options, embedding });
}
