import { createHash } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { db } from '../src/db/index.js';
import {
  knowledgeBaseReleases,
  knowledgeChunks,
  knowledgeDocuments,
} from '../src/db/schema.js';
import { chunkSource } from '../ingestion/chunking.js';

type KnowledgeTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Recomputes the immutable release manifest and document/chunk invariants. */
export async function verifyKnowledgeReleaseWith(
  tx: KnowledgeTx,
  releaseId: string,
  expectedBaseId?: string,
): Promise<{
  releaseId: string;
  knowledgeBaseId: string;
  manifestHash: string;
}> {
  const [release] = await tx
    .select({
      id: knowledgeBaseReleases.id,
      knowledgeBaseId: knowledgeBaseReleases.knowledgeBaseId,
      manifestHash: knowledgeBaseReleases.manifestHash,
      version: knowledgeBaseReleases.version,
      status: knowledgeBaseReleases.status,
    })
    .from(knowledgeBaseReleases)
    .where(eq(knowledgeBaseReleases.id, releaseId))
    .limit(1);
  if (
    !release ||
    (expectedBaseId && release.knowledgeBaseId !== expectedBaseId)
  )
    throw new Error(
      'Release inexistente ou fora do escopo da base autorizada.',
    );
  if (
    !release.manifestHash ||
    !['validated', 'published', 'superseded'].includes(release.status)
  )
    throw new Error('A release não possui manifesto validado.');

  const docs = await tx
    .select({
      id: knowledgeDocuments.id,
      sourceKey: knowledgeDocuments.sourceKey,
      sourceVersion: knowledgeDocuments.sourceVersion,
      contentHash: knowledgeDocuments.contentHash,
      content: knowledgeDocuments.content,
      role: knowledgeDocuments.role,
      metadata: knowledgeDocuments.metadata,
      chunkCount: sql<number>`count(${knowledgeChunks.id})::int`,
      embeddingCount: sql<number>`count(${knowledgeChunks.embedding})::int`,
      validEmbeddingCount: sql<number>`count(case when ${knowledgeChunks.embedding} is not null and vector_dims(${knowledgeChunks.embedding}) = 2048 and ${knowledgeChunks.embedding}::text !~ '(NaN|Infinity)' then 1 end)::int`,
      minIndex: sql<number>`min(${knowledgeChunks.chunkIndex})::int`,
      maxIndex: sql<number>`max(${knowledgeChunks.chunkIndex})::int`,
    })
    .from(knowledgeDocuments)
    .leftJoin(
      knowledgeChunks,
      eq(knowledgeChunks.documentId, knowledgeDocuments.id),
    )
    .where(eq(knowledgeDocuments.releaseId, releaseId))
    .groupBy(knowledgeDocuments.id)
    .orderBy(knowledgeDocuments.sourceKey);
  if (!docs.length) throw new Error('A release não contém documentos.');
  const chunks = await tx
    .select({
      documentId: knowledgeDocuments.id,
      index: knowledgeChunks.chunkIndex,
      content: knowledgeChunks.content,
    })
    .from(knowledgeChunks)
    .innerJoin(
      knowledgeDocuments,
      eq(knowledgeChunks.documentId, knowledgeDocuments.id),
    )
    .where(eq(knowledgeDocuments.releaseId, releaseId))
    .orderBy(knowledgeDocuments.id, knowledgeChunks.chunkIndex);
  for (const doc of docs) {
    const actual = createHash('sha256')
      .update(Buffer.from(doc.content, 'utf8'))
      .digest('hex');
    if (
      !doc.sourceKey ||
      !doc.sourceVersion ||
      !doc.contentHash ||
      actual !== doc.contentHash ||
      doc.chunkCount < 1 ||
      doc.embeddingCount !== doc.chunkCount ||
      doc.validEmbeddingCount !== doc.chunkCount ||
      doc.minIndex !== 0 ||
      doc.maxIndex !== doc.chunkCount - 1
    )
      throw new Error(
        'Integridade de documento, chunks ou embeddings inválida.',
      );
    if (
      doc.role !== 'complementary' &&
      doc.role !== 'mandatory_global_guidance'
    )
      throw new Error('Papel de documento inválido no manifesto.');
    const metadata =
      doc.metadata &&
      typeof doc.metadata === 'object' &&
      !Array.isArray(doc.metadata)
        ? (doc.metadata as Record<string, unknown>)[
            '__omnia_knowledge_ingestion'
          ]
        : undefined;
    const maxChars =
      metadata && typeof metadata === 'object' && !Array.isArray(metadata)
        ? (metadata as Record<string, unknown>).maxChunkChars
        : undefined;
    if (
      typeof maxChars !== 'number' ||
      !Number.isInteger(maxChars) ||
      maxChars < 128
    )
      throw new Error('Perfil de chunking ausente ou inválido.');
    const stored = chunks.filter((chunk) => chunk.documentId === doc.id);
    const expectedChunks = chunkSource(doc.content, {
      category: doc.role,
      maxChars,
    });
    if (
      stored.length !== expectedChunks.length ||
      stored.some(
        (chunk, index) =>
          chunk.index !== expectedChunks[index]?.index ||
          chunk.content !== expectedChunks[index]?.content,
      )
    )
      throw new Error(
        'Conteúdo ou ordenação dos chunks diverge da fonte validada.',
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
  if (manifestHash !== release.manifestHash)
    throw new Error('Manifesto não corresponde ao conteúdo persistido.');
  return { releaseId, knowledgeBaseId: release.knowledgeBaseId, manifestHash };
}

export async function verifyKnowledgeReleaseIntegrity(
  releaseId: string,
  expectedBaseId?: string,
) {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`,
    );
    return verifyKnowledgeReleaseWith(tx, releaseId, expectedBaseId);
  });
}
