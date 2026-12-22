import { exerciseApi } from './panel-flow.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { assertDisposableKnowledgeDatabase } from '../../../../packages/knowledge/test-utils/isolation.js';
import { initializeGlobalGuidance } from '../../../../packages/knowledge/canonical/initialize.js';
import {
  createKnowledgeBase,
  rollbackKnowledgeRelease,
} from '../../../../packages/knowledge/ingestion/release-pipeline.js';
import { resolveKnowledgeSnapshot } from '../../../../packages/knowledge/rag/publication-resolver.js';
import { searchSimilarChunksByEmbedding } from '../../../../packages/knowledge/vector-store/similarity-search.js';
import { closeDb } from '../../../../packages/knowledge/src/db/index.js';
import { closeDatabase, getPool } from '../../../src/db/client.js';
import { account } from '../../../src/services/knowledge/account.js';
import { KnowledgeUploadService } from '../../../src/services/knowledge/knowledge-upload.service.js';
import { nextJob } from '../../../src/services/knowledge/worker.js';
import type { Scope } from '../../../src/services/knowledge/draft.js';
await assertDisposableKnowledgeDatabase();
const dir = await mkdtemp(join(tmpdir(), 'omnia-uploads-'));
Object.assign(process.env, {
  KNOWLEDGE_UPLOAD_DIR: dir,
  NVIDIA_API_KEY: 'synthetic',
  EMBEDDING_PROTECTION_HMAC_KEY: randomUUID(),
  NVIDIA_EMBEDDING_MODEL: 'synthetic',
});
const vector = [1, ...Array<number>(2047).fill(0)];
let fail = false,
  calls = 0;
globalThis.fetch = async () => {
  calls++;
  return fail
    ? new Response('', { status: 503 })
    : Response.json({ data: [{ embedding: vector }] });
};
const scope = (n: string): Scope => ({
  actor: n,
  host: 'host_' + n,
  registryHost: 'host_' + n,
  tenant: n,
  role: 'admin',
});
const a = scope('a'),
  b = scope('b'),
  service = new KnowledgeUploadService();
const send = (
  value: string,
  s = a,
  replace?: string,
  key: string = randomUUID(),
) =>
  service.upload(
    s,
    {
      originalname: 'manual.txt',
      mimetype: 'text/plain',
      buffer: Buffer.from(value),
    },
    key,
    replace,
  );
const board = () => service.list(a);
const candidate = async () =>
  String((await board()).releases.find((r) => r.status !== 'published')!.id);
async function publish() {
  const id = await candidate();
  await service.release(a, id, 'validate');
  await service.release(a, id, 'publish');
  return id;
}
async function contents(s = a) {
  const { publications } = await resolveKnowledgeSnapshot({
    authorizedHostId: s.host,
  });
  return (
    await searchSimilarChunksByEmbedding({
      embedding: vector,
      publications,
      limit: 20,
    })
  )
    .map((x) => x.content)
    .sort();
}
try {
  await initializeGlobalGuidance();
  for (const s of [a, b]) {
    await createKnowledgeBase({ scope: 'host', hostId: s.host, name: s.host });
    await account(s);
  }
  const key = randomUUID(),
    first = await send('Alpha', a, undefined, key);
  assert.deepEqual(await send('Alpha', a, undefined, key), first);
  await assert.rejects(send('Bravo', a, undefined, key));
  await nextJob();
  const r1 = await publish();
  assert.deepEqual(await contents(), ['Alpha']);
  const count = calls;
  const second = await send('Bravo');
  const r = await candidate();
  await assert.rejects(service.release(a, r, 'validate'));
  await assert.rejects(service.release(b, r, 'publish'));
  await assert.rejects(service.release({ ...a, role: 'viewer' }, r, 'publish'));
  await assert.rejects(service.list(b, first.id));
  await assert.rejects(service.original(b, first.id));
  await assert.rejects(service.change(b, first.id, 'retry'));
  await assert.rejects(service.list({ ...a, host: b.host }));
  fail = true;
  await nextJob();
  fail = false;
  assert.deepEqual(await contents(), ['Alpha']);
  assert.equal((await board()).jobs[0].stage, 'queued');
  await getPool().query(
    'update knowledge_uploads set updated_at=now() where id=$1',
    [second.id],
  );
  await nextJob();
  await publish();
  assert.equal(calls - count, 2);
  assert.deepEqual(await contents(), ['Alpha', 'Bravo']);
  console.log('A/D: Alpha + Bravo preservados após 503 e retry');
  const doc = (await board()).documents.find((d) => d.original === first.id)!;
  await send('Alpha2', a, String(doc.id));
  await nextJob();
  await publish();
  assert.deepEqual(await contents(), ['Alpha2', 'Bravo']);
  const changed = (await board()).documents.find((d) => d.key === doc.key)!;
  await service.change(a, String(changed.id), 'remove');
  assert.deepEqual(await contents(), ['Alpha2', 'Bravo']);
  await publish();
  assert.deepEqual(await contents(), ['Bravo']);
  console.log('B/C: substituição e remoção isoladas');
  await Promise.all([send('Charlie'), send('Delta')]);
  await Promise.all([nextJob(), nextJob()]);
  const pending = await candidate();
  await service.release(a, pending, 'validate');
  const outcomes = await Promise.allSettled([
    service.release(a, pending, 'publish'),
    service.release(a, pending, 'publish'),
  ]);
  assert.equal(outcomes.filter((x) => x.status === 'fulfilled').length, 1);
  assert.deepEqual(await contents(), ['Bravo', 'Charlie', 'Delta']);
  await send('Bravo', b);
  await nextJob();
  const rb = String((await service.list(b)).releases[0].id);
  await service.release(b, rb, 'validate');
  await service.release(b, rb, 'publish');
  assert.deepEqual(await contents(b), ['Bravo']);
  const manual = await send(
    'BETA-4836 atendimento 10h43 Protocolo Horizonte',
    b,
  );
  await nextJob();
  const betaDraft = String(
    (await service.list(b)).releases.find((r) => r.status === 'building')!.id,
  );
  await assert.rejects(service.list(a, manual.id));
  await assert.rejects(service.release(a, betaDraft, 'validate'));
  await service.release(b, betaDraft, 'validate');
  await assert.rejects(service.release(a, betaDraft, 'publish'));
  await service.release(b, betaDraft, 'publish');
  assert.ok((await contents(b)).some((t) => t.includes('BETA-4836')));
  assert.deepEqual(await contents(), ['Bravo', 'Charlie', 'Delta']);
  await send('Echo');
  await nextJob();
  const stale = await candidate();
  await service.release(a, stale, 'validate');
  await rollbackKnowledgeRelease(
    String((await account(a)).hosts[0].baseId),
    r1,
  );
  await assert.rejects(service.release(a, stale, 'publish'));
  assert.deepEqual(await contents(), ['Alpha']);
  await service.release(a, stale, 'abandon');
  const invalid = await send('   ');
  await nextJob();
  await assert.rejects(service.release(a, await candidate(), 'validate'));
  await assert.rejects(service.change(a, invalid.id, 'retry'));
  await service.change(a, invalid.id, 'discard');
  const interrupted = await send('Retomado');
  await getPool().query(
    "update knowledge_uploads set attempts=1,status='processing',updated_at=now()-interval '3 minutes' where id=$1",
    [interrupted.id],
  );
  await nextJob();
  assert.equal((await service.list(a, interrupted.id)).jobs[0].attempts, 2);
  const retry = await send('Reprocessado');
  fail = true;
  for (let i = 0; i < 3; i++) {
    await getPool().query(
      'update knowledge_uploads set updated_at=now() where id=$1',
      [retry.id],
    );
    await nextJob();
  }
  fail = false;
  assert.equal((await service.list(a, retry.id)).jobs[0].status, 'failed');
  await getPool().query(
    'update knowledge_uploads set updated_at=now() where id=$1',
    [retry.id],
  );
  const retried = await Promise.allSettled([
    service.change(a, retry.id, 'retry'),
    service.change(a, retry.id, 'retry'),
  ]);
  assert.equal(retried.filter((x) => x.status === 'fulfilled').length, 1);
  await nextJob();
  assert.equal((await service.list(a, retry.id)).jobs[0].status, 'ready');
  await service.release(a, await candidate(), 'abandon');
  await exerciseApi(dir);
  console.log('E/F: concorrência, isolamento, rollback e candidata obsoleta');
} finally {
  await closeDb();
  await closeDatabase();
  await rm(dir, { recursive: true, force: true });
}
