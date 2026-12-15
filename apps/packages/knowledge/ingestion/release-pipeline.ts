import { createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../src/db/index.js';
import {
  knowledgeBaseReleases,
  knowledgeBases,
  knowledgeChunks,
  knowledgeDocuments,
} from '../src/db/schema.js';
import {
  ingestKnowledgeDocument,
  type IngestKnowledgeDocumentInput,
  type IngestKnowledgeDocumentResult,
} from './ingest-document.js';
import { publishKnowledgeRelease } from '../rag/release-publisher.js';

export async function createKnowledgeBase(input: {
  name: string;
  description?: string;
  scope: 'global' | 'host';
  hostId?: string;
}) {
  if (input.scope === 'host' && !input.hostId?.trim())
    throw new Error('Base de hospedeiro requer host_id confiável.');
  if (input.scope === 'global' && input.hostId !== undefined)
    throw new Error('Base Global não pode receber host_id.');
  const [base] = await db
    .insert(knowledgeBases)
    .values({
      name: input.name,
      description: input.description,
      scope: input.scope,
      hostId: input.scope === 'host' ? input.hostId!.trim() : null,
    })
    .returning();
  if (!base) throw new Error('Falha ao criar Base de Conhecimento.');
  return base;
}

export async function createCandidateRelease(
  knowledgeBaseId: string,
  version: string,
) {
  if (!version.trim())
    throw new Error('A versão da release não pode estar vazia.');
  const [base] = await db
    .select({ scope: knowledgeBases.scope })
    .from(knowledgeBases)
    .where(eq(knowledgeBases.id, knowledgeBaseId))
    .limit(1);
  if (!base?.scope) throw new Error('Uma release exige uma base classificada.');
  const [release] = await db
    .insert(knowledgeBaseReleases)
    .values({ knowledgeBaseId, version: version.trim() })
    .returning();
  if (!release) throw new Error('Falha ao criar release candidata.');
  return release;
}

export async function processReleaseDocuments(
  knowledgeBaseId: string,
  releaseId: string,
  documents: Omit<
    IngestKnowledgeDocumentInput,
    'knowledgeBaseId' | 'releaseId'
  >[],
): Promise<IngestKnowledgeDocumentResult[]> {
  const result: IngestKnowledgeDocumentResult[] = [];
  for (const document of documents) {
    result.push(
      await ingestKnowledgeDocument({
        ...document,
        knowledgeBaseId,
        releaseId,
      }),
    );
  }
  return result;
}

/** Validates and freezes a complete candidate before it can be published. */
export async function validateKnowledgeRelease(
  releaseId: string,
): Promise<string> {
  return db.transaction(async (tx) => {
    const [release] = await tx
      .select({
        id: knowledgeBaseReleases.id,
        knowledgeBaseId: knowledgeBaseReleases.knowledgeBaseId,
        version: knowledgeBaseReleases.version,
        status: knowledgeBaseReleases.status,
      })
      .from(knowledgeBaseReleases)
      .where(eq(knowledgeBaseReleases.id, releaseId))
      .for('update');
    if (!release || release.status !== 'building')
      throw new Error('Somente uma release building pode ser validada.');
    const [base] = await tx
      .select({ scope: knowledgeBases.scope })
      .from(knowledgeBases)
      .where(eq(knowledgeBases.id, release.knowledgeBaseId))
      .limit(1);
    if (!base?.scope)
      throw new Error('A base da release não está classificada.');

    const docs = await tx
      .select({
        id: knowledgeDocuments.id,
        sourceKey: knowledgeDocuments.sourceKey,
        role: knowledgeDocuments.role,
        sourceVersion: knowledgeDocuments.sourceVersion,
        contentHash: knowledgeDocuments.contentHash,
        chunkCount: sql<number>`count(${knowledgeChunks.id})::int`,
        embeddingCount: sql<number>`count(${knowledgeChunks.embedding})::int`,
      })
      .from(knowledgeDocuments)
      .leftJoin(
        knowledgeChunks,
        eq(knowledgeChunks.documentId, knowledgeDocuments.id),
      )
      .where(eq(knowledgeDocuments.releaseId, releaseId))
      .groupBy(knowledgeDocuments.id)
      .orderBy(knowledgeDocuments.sourceKey);
    if (docs.length === 0)
      throw new Error('Uma release não pode ser validada sem documentos.');
    if (
      docs.some(
        (doc) =>
          !doc.sourceKey ||
          !doc.sourceVersion ||
          !doc.contentHash ||
          doc.chunkCount < 1 ||
          doc.chunkCount !== doc.embeddingCount,
      )
    ) {
      throw new Error(
        'Todos os documentos precisam ter identidade, hash e chunks com embeddings completos.',
      );
    }
    if (
      base.scope === 'global' &&
      docs.filter(
        (doc) =>
          doc.role === 'mandatory_global_guidance' &&
          doc.sourceKey === 'omnia/global/core-guidance',
      ).length !== 1
    ) {
      throw new Error(
        'A release Global precisa conter exatamente um documento obrigatório canônico.',
      );
    }
    const manifest = JSON.stringify({
      knowledgeBaseId: release.knowledgeBaseId,
      version: release.version,
      documents: docs.map(
        ({ sourceKey, sourceVersion, contentHash, role, chunkCount }) => ({
          sourceKey,
          sourceVersion,
          contentHash,
          role,
          chunkCount,
        }),
      ),
    });
    const manifestHash = createHash('sha256')
      .update(manifest, 'utf8')
      .digest('hex');
    await tx
      .update(knowledgeBaseReleases)
      .set({ manifestHash, status: 'validated' })
      .where(eq(knowledgeBaseReleases.id, releaseId));
    return manifestHash;
  });
}

export async function publishValidatedRelease(
  knowledgeBaseId: string,
  releaseId: string,
): Promise<void> {
  return publishKnowledgeRelease(knowledgeBaseId, releaseId);
}

export async function rollbackKnowledgeRelease(
  knowledgeBaseId: string,
  supersededReleaseId: string,
): Promise<void> {
  const [release] = await db
    .select({
      status: knowledgeBaseReleases.status,
      knowledgeBaseId: knowledgeBaseReleases.knowledgeBaseId,
    })
    .from(knowledgeBaseReleases)
    .where(eq(knowledgeBaseReleases.id, supersededReleaseId))
    .limit(1);
  if (
    release?.knowledgeBaseId !== knowledgeBaseId ||
    release.status !== 'superseded'
  ) {
    throw new Error('Rollback exige uma release superseded da mesma base.');
  }
  await publishKnowledgeRelease(knowledgeBaseId, supersededReleaseId);
}
