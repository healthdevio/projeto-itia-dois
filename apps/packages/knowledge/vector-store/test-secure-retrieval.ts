import 'dotenv/config';
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { closeDb, db } from '../src/db/index.js';
import {
  knowledgeBases,
  knowledgeBaseReleases,
  knowledgeChunks,
  knowledgeDocuments,
} from '../src/db/schema.js';
import { resolveKnowledgePublications } from '../rag/publication-resolver.js';
import {
  EMBEDDING_DIMENSIONS,
  searchSimilarChunksByEmbedding,
} from './similarity-search.js';
import {
  createCandidateRelease,
  validateKnowledgeRelease,
} from '../ingestion/release-pipeline.js';
import { assertDisposableKnowledgeDatabase } from '../test-utils/isolation.js';
import { loadCanonicalGuidance } from '../canonical/source.js';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const vector = Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) =>
  i === 0 ? 1 : 0,
);
const hash = (letter: string) => letter.repeat(64);

async function main(): Promise<void> {
  await assertDisposableKnowledgeDatabase();
  const baseIds: string[] = [];
  try {
    const createBase = async (
      name: string,
      scope: 'global' | 'host',
      hostId: string | null,
    ) => {
      const [base] = await db
        .insert(knowledgeBases)
        .values({ name, scope, hostId })
        .returning();
      if (!base) throw new Error('Falha ao criar base sintética.');
      baseIds.push(base.id);
      return base;
    };
    const global = await createBase('synthetic-secure-global', 'global', null);
    const host01 = await createBase(
      'synthetic-secure-host01',
      'host',
      'host_01',
    );
    const host02 = await createBase(
      'synthetic-secure-host02',
      'host',
      'host_02',
    );

    const candidate = await createCandidateRelease(
      global.id,
      'candidate-without-guidance',
    );
    const [candidateDoc] = await db
      .insert(knowledgeDocuments)
      .values({
        knowledgeBaseId: global.id,
        releaseId: candidate.id,
        sourceKey: 'global/candidate-only-complement',
        role: 'complementary',
        sourceVersion: '1',
        contentHash: hash('a'),
        title: 'candidate complement',
        content: 'candidate only',
      })
      .returning();
    if (!candidateDoc)
      throw new Error('Falha ao criar documento de candidata.');
    await db
      .insert(knowledgeChunks)
      .values({
        documentId: candidateDoc.id,
        content: 'candidate only',
        chunkIndex: 0,
        embedding: vector,
      });
    let missingMandatoryRejected = false;
    try {
      await validateKnowledgeRelease(candidate.id);
    } catch (error) {
      missingMandatoryRejected =
        error instanceof Error &&
        error.message.includes('documento obrigatório');
    }
    assert(
      missingMandatoryRejected,
      'Candidata Global deve poder ser criada e processada, mas não validada sem a orientação obrigatória.',
    );

    const makeRelease = async (baseId: string, version: string) => {
      const [release] = await db
        .insert(knowledgeBaseReleases)
        .values({ knowledgeBaseId: baseId, version })
        .returning();
      if (!release) throw new Error('Falha ao criar release sintética.');
      return release;
    };
    const globalRelease = await makeRelease(global.id, 'synthetic-1');
    const host01Release = await makeRelease(host01.id, 'synthetic-1');
    const host02Release = await makeRelease(host02.id, 'synthetic-1');

    const makeDocument = async (
      baseId: string,
      releaseId: string | null,
      sourceKey: string,
      role: 'mandatory_global_guidance' | 'complementary',
      letter: string,
      contentOverride?: string,
    ) => {
      const content = contentOverride ?? `synthetic content ${sourceKey}`;
      const [doc] = await db
        .insert(knowledgeDocuments)
        .values({
          knowledgeBaseId: baseId,
          releaseId,
          sourceKey,
          role: releaseId ? role : null,
          sourceVersion: releaseId ? '1' : null,
          contentHash: releaseId
            ? contentOverride
              ? createHash('sha256')
                  .update(Buffer.from(content, 'utf8'))
                  .digest('hex')
              : hash(letter)
            : null,
          title: sourceKey,
          content,
        })
        .returning();
      if (!doc) throw new Error('Falha ao criar documento sintético.');
      await db
        .insert(knowledgeChunks)
        .values({
          documentId: doc.id,
          content: `chunk ${sourceKey}`,
          chunkIndex: 0,
          embedding: vector,
        });
      return doc;
    };

    const canonical = await loadCanonicalGuidance();
    await makeDocument(
      global.id,
      globalRelease.id,
      'omnia/global/core-guidance',
      'mandatory_global_guidance',
      'a',
      canonical.text,
    );
    await makeDocument(
      global.id,
      globalRelease.id,
      'global/complement',
      'complementary',
      'b',
    );
    await makeDocument(
      host01.id,
      host01Release.id,
      'host01/complement',
      'complementary',
      'c',
    );
    await makeDocument(
      host02.id,
      host02Release.id,
      'host02/private',
      'complementary',
      'd',
    );
    await makeDocument(
      global.id,
      null,
      'legacy/unversioned',
      'complementary',
      'e',
    );

    // Simulates a pre-migration unclassified legacy base in this disposable test database.
    await db.execute(
      sql`ALTER TABLE knowledge_bases DISABLE TRIGGER knowledge_bases_scope_guard`,
    );
    const [legacyBase] = await db
      .insert(knowledgeBases)
      .values({
        name: 'synthetic-unclassified-legacy',
        scope: null,
        hostId: null,
      })
      .returning();
    if (!legacyBase) throw new Error('Falha ao criar base legada sintética.');
    baseIds.push(legacyBase.id);
    await db.execute(
      sql`ALTER TABLE knowledge_bases ENABLE TRIGGER knowledge_bases_scope_guard`,
    );
    await makeDocument(
      legacyBase.id,
      null,
      'legacy/unclassified',
      'complementary',
      'f',
    );

    for (const release of [globalRelease, host01Release, host02Release]) {
      await db
        .update(knowledgeBaseReleases)
        .set({ manifestHash: hash('f'), status: 'validated' })
        .where(sql`${knowledgeBaseReleases.id} = ${release.id}`);
      await db
        .update(knowledgeBaseReleases)
        .set({ status: 'published' })
        .where(sql`${knowledgeBaseReleases.id} = ${release.id}`);
    }

    const publications = await resolveKnowledgePublications({
      authorizedHostId: 'host_01',
    });
    assert(
      publications.length === 2 &&
        publications.some((p) => p.hostId === 'host_01'),
      'Resolver deve devolver Base Global e somente host_01.',
    );

    const results = await searchSimilarChunksByEmbedding({
      embedding: vector,
      publications,
      limit: 20,
    });
    const sources = results.map(
      (result) => result.documentSource ?? result.documentTitle,
    );
    assert(
      results.length === 2,
      `Esperados 2 chunks complementares permitidos; recebidos ${results.length}: ${sources.join(', ')}`,
    );
    assert(
      results.every(
        (result) => result.documentTitle !== 'omnia/global/core-guidance',
      ),
      'A orientação obrigatória não deve ser repetida pelo RAG.',
    );
    assert(
      results.some((result) => result.knowledgeBaseId === global.id),
      'Documento complementar global deve permanecer recuperável.',
    );
    assert(
      results.some((result) => result.knowledgeBaseId === host01.id),
      'Documento do hospedeiro autorizado deve permanecer recuperável.',
    );
    assert(
      results.every(
        (result) =>
          result.knowledgeBaseId !== host02.id &&
          result.knowledgeBaseId !== legacyBase.id,
      ),
      'Dados de outro hospedeiro e base legada devem ficar isolados.',
    );

    let rejected = false;
    try {
      await searchSimilarChunksByEmbedding({
        embedding: vector,
        publications: [],
        limit: 1,
      });
    } catch {
      rejected = true;
    }
    assert(
      rejected,
      'Busca sem publicações resolvidas deve falhar antes de consultar o banco.',
    );
    console.log(
      'Teste de recuperação segura passou: global complementar + host autorizado; obrigatório, legado e host alheio excluídos.',
    );
  } finally {
    // Releases are immutable records and intentionally survive base deletion restrictions;
    // the disposable PostgreSQL database is dropped by the test harness.
    await closeDb();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
