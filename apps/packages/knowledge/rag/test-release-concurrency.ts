import 'dotenv/config';
import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { Pool } from 'pg';
import { closeDb, db } from '../src/db/index.js';
import {
  knowledgeBases,
  knowledgeBaseReleases,
  knowledgeDocuments,
  knowledgeChunks,
} from '../src/db/schema.js';
import { publishKnowledgeRelease } from './release-publisher.js';
import {
  rollbackKnowledgeRelease,
  validateKnowledgeRelease,
} from '../ingestion/release-pipeline.js';
import { EMBEDDING_DIMENSIONS } from '../vector-store/similarity-search.js';
import { assertDisposableKnowledgeDatabase } from '../test-utils/isolation.js';

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
const vector = Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) =>
  i === 0 ? 1 : 0,
);
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main(): Promise<void> {
  await assertDisposableKnowledgeDatabase();
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
  const clientA = await pool.connect();
  const clientB = await pool.connect();
  try {
    const [base] = await db
      .insert(knowledgeBases)
      .values({
        name: 'synthetic-release-concurrency',
        scope: 'host',
        hostId: `test_concurrency_${Date.now()}`,
      })
      .returning();
    if (!base) throw new Error('Falha ao criar base de concorrência.');

    const releases = [] as Array<{ id: string; version: string }>;
    for (const version of ['v1', 'v2', 'v3', 'v4']) {
      const [release] = await db
        .insert(knowledgeBaseReleases)
        .values({ knowledgeBaseId: base.id, version })
        .returning();
      if (!release) throw new Error(`Falha ao criar ${version}.`);
      releases.push(release);
      const [doc] = await db
        .insert(knowledgeDocuments)
        .values({
          knowledgeBaseId: base.id,
          releaseId: release.id,
          sourceKey: 'test/concurrency-doc',
          role: 'complementary',
          sourceVersion: version,
          contentHash: createHash('sha256')
            .update(`content ${version}`)
            .digest('hex'),
          title: version,
          content: `content ${version}`,
          metadata: {
            __omnia_knowledge_ingestion: {
              chunker: 'lossless-v1',
              maxChunkChars: 4000,
              embeddingModel: 'synthetic-test',
            },
          },
        })
        .returning();
      if (!doc) throw new Error(`Falha ao criar documento ${version}.`);
      await db.insert(knowledgeChunks).values({
        documentId: doc.id,
        content: `content ${version}`,
        chunkIndex: 0,
        embedding: vector,
      });
      await validateKnowledgeRelease(release.id);
    }

    await publishKnowledgeRelease(base.id, releases[0]!.id);

    // A failing trigger simulates a database failure after the previous version was superseded.
    await db.execute(
      sql.raw(
        `CREATE FUNCTION test_fail_new_publication() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id = '${releases[1]!.id}'::uuid AND NEW.status = 'published' THEN RAISE EXCEPTION 'injected publish failure'; END IF; RETURN NEW; END $$`,
      ),
    );
    await db.execute(
      sql`CREATE TRIGGER test_fail_new_publication BEFORE UPDATE OF status ON knowledge_base_releases FOR EACH ROW EXECUTE FUNCTION test_fail_new_publication()`,
    );
    let failed = false;
    try {
      await publishKnowledgeRelease(base.id, releases[1]!.id);
    } catch {
      failed = true;
    }
    await db.execute(
      sql`DROP TRIGGER test_fail_new_publication ON knowledge_base_releases`,
    );
    await db.execute(sql`DROP FUNCTION test_fail_new_publication()`);
    const afterFailure = await db
      .select({
        id: knowledgeBaseReleases.id,
        status: knowledgeBaseReleases.status,
      })
      .from(knowledgeBaseReleases)
      .where(sql`${knowledgeBaseReleases.knowledgeBaseId} = ${base.id}`);
    assert(failed, 'A falha injetada deveria ser propagada.');
    assert(
      afterFailure.find((r) => r.id === releases[0]!.id)?.status ===
        'published',
      'A publicação anterior deve sobreviver à falha.',
    );
    assert(
      afterFailure.filter((r) => r.status === 'published').length === 1,
      'A falha não deve deixar zero ou duas publicações ativas.',
    );

    // An in-flight reader's SHARE lock keeps its resolved active release available.
    await clientA.query('BEGIN');
    await clientA.query(
      "SELECT id FROM knowledge_base_releases WHERE id = $1 AND status = 'published' FOR SHARE",
      [releases[0]!.id],
    );
    let replacementSettled = false;
    const replacement = publishKnowledgeRelease(base.id, releases[1]!.id).then(
      () => {
        replacementSettled = true;
      },
    );
    await delay(150);
    assert(
      !replacementSettled,
      'A substituição deve aguardar consultas em andamento que mantêm lock compartilhado.',
    );
    await clientA.query('COMMIT');
    await replacement;

    // Two independent transactions publish concurrently; the base row lock serializes them.
    await Promise.all([
      publishKnowledgeRelease(base.id, releases[1]!.id),
      publishKnowledgeRelease(base.id, releases[2]!.id),
    ]);
    const afterRace = await db
      .select({
        id: knowledgeBaseReleases.id,
        status: knowledgeBaseReleases.status,
      })
      .from(knowledgeBaseReleases)
      .where(sql`${knowledgeBaseReleases.knowledgeBaseId} = ${base.id}`);
    assert(
      afterRace.filter((r) => r.status === 'published').length === 1,
      'Publicações simultâneas devem deixar exatamente uma ativa.',
    );

    // Hold validation's release-row lock while another session attempts to alter its chunks.
    await clientA.query('BEGIN');
    await clientA.query(
      'SELECT id FROM knowledge_base_releases WHERE id = $1 FOR UPDATE',
      [releases[3]!.id],
    );
    let mutationSettled = false;
    const mutation = clientB
      .query(
        'INSERT INTO knowledge_chunks (document_id, content, chunk_index, embedding) SELECT id, $2, 1, $3::vector FROM knowledge_documents WHERE release_id = $1',
        [releases[3]!.id, 'concurrent-mutation', `[${vector.join(',')}]`],
      )
      .then(
        () => {
          mutationSettled = true;
          return true;
        },
        () => {
          mutationSettled = true;
          return false;
        },
      );
    await delay(150);
    assert(
      !mutationSettled,
      'A alteração concorrente deve aguardar o lock da release.',
    );
    await clientA.query('COMMIT');
    assert(
      !(await mutation),
      'Após a validação, a alteração concorrente deve ser recusada.',
    );
    const active = await db
      .select({ id: knowledgeBaseReleases.id })
      .from(knowledgeBaseReleases)
      .where(
        sql`${knowledgeBaseReleases.knowledgeBaseId} = ${base.id} AND status = 'published'`,
      );
    assert(
      active.length === 1,
      'O teste de concorrência não deve comprometer publicação ativa.',
    );
    await rollbackKnowledgeRelease(base.id, releases[0]!.id);
    const afterRollback = await db
      .select({
        id: knowledgeBaseReleases.id,
        status: knowledgeBaseReleases.status,
      })
      .from(knowledgeBaseReleases)
      .where(sql`${knowledgeBaseReleases.knowledgeBaseId} = ${base.id}`);
    assert(
      afterRollback.find((r) => r.id === releases[0]!.id)?.status ===
        'published',
      'Rollback deve reativar a versão escolhida.',
    );
    assert(
      afterRollback.filter((r) => r.status === 'published').length === 1,
      'Rollback também deve preservar uma única versão ativa.',
    );
    console.log(
      'Teste de releases passou: falha atômica, leitores protegidos durante substituição, publicações paralelas serializadas, alteração concorrente bloqueada durante validação e rollback.',
    );
  } finally {
    await clientA.query('ROLLBACK').catch(() => undefined);
    clientA.release();
    clientB.release();
    await pool.end();
    await closeDb();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
});
