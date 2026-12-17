import assert from 'node:assert/strict';
import { initializeGlobalGuidance } from '../canonical/initialize.js';
import { resolveKnowledgeSnapshot } from '../rag/publication-resolver.js';
import 'dotenv/config';
import { sql } from 'drizzle-orm';
import { closeDb, db } from '../src/db/index.js';
import { knowledgeChunks, knowledgeDocuments } from '../src/db/schema.js';
import { EMBEDDING_DIMENSIONS } from '../vector-store/similarity-search.js';
import { ingestKnowledgeDocument } from './ingest-document.js';
import {
  createKnowledgeBase,
  createCandidateRelease,
  validateKnowledgeRelease,
} from './release-pipeline.js';
import { assertDisposableKnowledgeDatabase } from '../test-utils/isolation.js';

function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
const validEmbedding = () =>
  Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => (i === 0 ? 1 : 0));

async function main(): Promise<void> {
  await assertDisposableKnowledgeDatabase();
  let calls = 0;
  const generator = async (_text: string) => {
    calls += 1;
    return validEmbedding();
  };
  try {
    const base = await createKnowledgeBase({
      name: 'synthetic-ingest-test',
      scope: 'host',
      hostId: `test_ingest_${Date.now()}`,
    });
    const release = await createCandidateRelease(base.id, 'v1');
    const sourceBytes = Buffer.from(
      'Cabeçalho\n\nTexto fonte com emoji 😀.',
      'utf8',
    );
    const input = {
      knowledgeBaseId: base.id,
      releaseId: release.id,
      sourceKey: 'test/idempotent-source',
      role: 'complementary' as const,
      sourceVersion: '1',
      title: 'Fonte sintética',
      metadata: { owner: 'equipe-a', labels: ['original'] },
      sourceBytes,
      generate: generator,
      maxChunkChars: 128,
      embeddingModel: 'embedding-model-v1',
    };

    const first = await ingestKnowledgeDocument(input);
    expect(
      first.embeddingsGenerated === first.chunks && !first.contentUnchanged,
      'Primeira ingestão deve gerar vetores para fonte nova.',
    );
    const callsAfterFirst = calls;

    const repeated = await ingestKnowledgeDocument(input);
    expect(
      repeated.unchanged &&
        repeated.contentUnchanged &&
        !repeated.metadataUpdated,
      'Repetição idêntica deve ser no-op completo.',
    );
    expect(
      calls === callsAfterFirst && repeated.embeddingsGenerated === 0,
      'No-op não deve regenerar embeddings.',
    );

    const versionOnly = await ingestKnowledgeDocument({
      ...input,
      sourceVersion: '2',
    });
    expect(
      !versionOnly.unchanged &&
        versionOnly.contentUnchanged &&
        versionOnly.metadataUpdated,
      'Mudança só de sourceVersion deve atualizar metadados sem declarar no-op.',
    );
    expect(
      versionOnly.embeddingsGenerated === 0 && calls === callsAfterFirst,
      'Mudança de versão da fonte não deve gerar embeddings.',
    );

    const titleOnly = await ingestKnowledgeDocument({
      ...input,
      sourceVersion: '2',
      title: 'Título atualizado',
    });
    expect(
      titleOnly.contentUnchanged &&
        titleOnly.metadataUpdated &&
        titleOnly.embeddingsGenerated === 0,
      'Mudança só de título deve atualizar metadados sem embeddings.',
    );

    const userMetadataOnly = await ingestKnowledgeDocument({
      ...input,
      sourceVersion: '2',
      title: 'Título atualizado',
      metadata: { owner: 'equipe-b', labels: ['revisado'], prioridade: 2 },
    });
    expect(
      userMetadataOnly.contentUnchanged &&
        userMetadataOnly.metadataUpdated &&
        userMetadataOnly.embeddingsGenerated === 0,
      'Mudança de metadata deve persistir sem regenerar vetores.',
    );
    expect(
      calls === callsAfterFirst,
      'Atualizações apenas de metadados não podem chamar o gerador.',
    );

    const changedBytes = Buffer.from(
      'Cabeçalho\n\nTexto fonte atualizado e maior.',
      'utf8',
    );
    const contentChanged = await ingestKnowledgeDocument({
      ...input,
      sourceVersion: '3',
      title: 'Título atualizado',
      metadata: { owner: 'equipe-b', labels: ['revisado'], prioridade: 2 },
      sourceBytes: changedBytes,
    });
    expect(
      !contentChanged.contentUnchanged &&
        contentChanged.embeddingsGenerated === contentChanged.chunks,
      'Mudança de conteúdo deve recalcular embeddings.',
    );
    expect(
      contentChanged.documentId === first.documentId &&
        contentChanged.contentHash !== first.contentHash,
      'Atualização mantém identidade e altera hash.',
    );
    const callsAfterContent = calls;

    const chunkerChanged = await ingestKnowledgeDocument({
      ...input,
      sourceVersion: '3',
      title: 'Título atualizado',
      metadata: { owner: 'equipe-b', labels: ['revisado'], prioridade: 2 },
      sourceBytes: changedBytes,
      maxChunkChars: 256,
    });
    expect(
      chunkerChanged.contentUnchanged &&
        chunkerChanged.embeddingsGenerated === chunkerChanged.chunks,
      'Mudança do perfil de chunking deve recalcular os vetores do perfil.',
    );
    const callsAfterChunker = calls;

    const modelChanged = await ingestKnowledgeDocument({
      ...input,
      sourceVersion: '3',
      title: 'Título atualizado',
      metadata: { owner: 'equipe-b', labels: ['revisado'], prioridade: 2 },
      sourceBytes: changedBytes,
      maxChunkChars: 256,
      embeddingModel: 'embedding-model-v2',
    });
    expect(
      modelChanged.contentUnchanged &&
        modelChanged.embeddingsGenerated === modelChanged.chunks,
      'Mudança de modelo de embedding deve recalcular vetores.',
    );
    const callsAfterModel = calls;
    const finalRepeat = await ingestKnowledgeDocument({
      ...input,
      sourceVersion: '3',
      title: 'Título atualizado',
      metadata: { owner: 'equipe-b', labels: ['revisado'], prioridade: 2 },
      sourceBytes: changedBytes,
      maxChunkChars: 256,
      embeddingModel: 'embedding-model-v2',
    });
    expect(
      finalRepeat.unchanged &&
        finalRepeat.embeddingsGenerated === 0 &&
        calls === callsAfterModel,
      'Repetição do perfil final deve ser idempotente.',
    );
    expect(
      callsAfterChunker > callsAfterContent &&
        callsAfterModel > callsAfterChunker,
      'Alterações de parâmetros devem regenerar vetores uma vez por chunk.',
    );

    const secondRelease = await createCandidateRelease(base.id, 'v2');
    let rejected = false;
    try {
      await ingestKnowledgeDocument({
        ...input,
        releaseId: secondRelease.id,
        sourceKey: 'test/bad-embedding',
        generate: async () => [1],
      });
    } catch {
      rejected = true;
    }
    expect(
      rejected,
      'Embedding inválido deve ser rejeitado antes da persistência.',
    );

    const manifestHash = await validateKnowledgeRelease(release.id);
    expect(
      /^[0-9a-f]{64}$/.test(manifestHash),
      'Manifesto validado precisa ser SHA-256.',
    );
    const stored = await db
      .select({
        hash: knowledgeDocuments.contentHash,
        sourceVersion: knowledgeDocuments.sourceVersion,
        title: knowledgeDocuments.title,
        metadata: knowledgeDocuments.metadata,
      })
      .from(knowledgeDocuments)
      .where(sql`${knowledgeDocuments.id} = ${first.documentId}`);
    expect(
      stored[0]?.hash === contentChanged.contentHash,
      'Hash final deve estar persistido.',
    );
    expect(
      stored[0]?.sourceVersion === '3' &&
        stored[0]?.title === 'Título atualizado',
      'Versão e título finais devem estar persistidos.',
    );
    expect(
      (stored[0]?.metadata as Record<string, unknown>)?.owner === 'equipe-b',
      'Metadata de usuário atualizada deve estar persistida.',
    );
    const storedChunks = await db
      .select({ metadata: knowledgeChunks.metadata })
      .from(knowledgeChunks)
      .where(eqDoc(first.documentId));
    expect(
      storedChunks.every(
        (chunk) =>
          (chunk.metadata as Record<string, unknown>).source_version === '3',
      ),
      'Metadados de versão dos chunks também devem ser atualizados.',
    );

    // The isolated runner removes real credentials. Never contact the provider.
    const originalFetch = globalThis.fetch;
    const previousKey = process.env.NVIDIA_API_KEY;
    try {
      process.env.NVIDIA_API_KEY = 'mock';
      globalThis.fetch = async () => new Response(null, { status: 503 });
      await assert.rejects(initializeGlobalGuidance, /HTTP 503/);
      await assert.rejects(resolveKnowledgeSnapshot, /encontradas 0/);

      globalThis.fetch = async () =>
        Response.json({ data: [{ embedding: validEmbedding() }] });
      await initializeGlobalGuidance();
      const initial = await resolveKnowledgeSnapshot();
      globalThis.fetch = async () => assert.fail('Unexpected embedding call');
      await initializeGlobalGuidance();
      const unchanged = await resolveKnowledgeSnapshot();
      assert.equal(
        unchanged.mandatoryGuidance.releaseId,
        initial.mandatoryGuidance.releaseId,
      );
    } finally {
      globalThis.fetch = originalFetch;
      if (previousKey === undefined) delete process.env.NVIDIA_API_KEY;
      else process.env.NVIDIA_API_KEY = previousKey;
    }

    console.log(
      'Teste de ingestão passou: hash, no-op, atualização transacional de metadados, perfis de chunk/modelo e embeddings mockados.',
    );
  } finally {
    await closeDb();
  }
}

function eqDoc(documentId: string) {
  return sql`${knowledgeChunks.documentId} = ${documentId}`;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
