import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { getPool } from '../src/db/client.js';
import { retainWidgetData } from '../src/db/retention.js';
import { account } from '../src/services/knowledge/account.js';
import { KnowledgeUploadService } from '../src/services/knowledge/knowledge-upload.service.js';
import { pathFor } from '../src/services/knowledge/worker.js';

// Called only by the disposable Registry fixture.
export async function checkRetention(dir: string) {
  process.env.KNOWLEDGE_UPLOAD_DIR = dir;
  const db = getPool();
  const scope = {
    tenant: 'retention',
    host: 'host_retention',
    registryHost: 'host_retention',
    actor: 'demo',
    role: 'admin' as const,
  };
  await account(scope);
  const service = new KnowledgeUploadService();
  const { id } = await service.upload(
    scope,
    {
      originalname: 'sample.txt',
      mimetype: 'text/plain',
      buffer: Buffer.from('sample'),
    },
    randomUUID(),
  );
  const file = pathFor(scope.tenant, scope.host, id);
  const { jobs } = await service.list(scope, id);
  const other = {
    ...scope,
    tenant: 'other',
    host: 'host_other',
    registryHost: 'host_other',
  };
  await account(other);
  await assert.rejects(service.original(other, id), { status: 404 });
  await assert.rejects(service.release(other, jobs[0].releaseId, 'abandon'), {
    status: 404,
  });
  await assert.rejects(service.list({ ...other, host: scope.host }, id), {
    status: 404,
  });
  await service.release(scope, jobs[0].releaseId, 'abandon');
  await db.query(
    "update knowledge_uploads set updated_at=now()-interval '31 days' where id=$1",
    [id],
  );
  await db.query(`insert into conversations(id,user_id,updated_at) values
    ('expired','registry:test',now()-interval '31 days'),
    ('recent','registry:test',now()), ('standalone','demo',now()-interval '31 days')`);
  await db.query(
    "insert into messages(conversation_id,message_id,role,content,origin) values('expired','m','user','sample','frontend')",
  );
  await assert.rejects(retainWidgetData(0, true));
  const preview = await retainWidgetData(30);
  assert.equal(preview.originals, 1);
  assert.equal(preview.conversations, 1);
  assert.ok(existsSync(file));
  const applied = await retainWidgetData(30, true);
  assert.equal(applied.originals, 1);
  assert.equal(applied.conversations, 1);
  assert.ok(!existsSync(file));
  assert.equal(
    (await db.query("select from messages where conversation_id='expired'"))
      .rowCount,
    0,
  );
  assert.equal(
    (
      await db.query(
        "select from conversations where id in ('recent','standalone')",
      )
    ).rowCount,
    2,
  );
  assert.equal(
    (await db.query('select from knowledge_requests where upload_id=$1', [id]))
      .rowCount,
    0,
  );
  assert.equal((await retainWidgetData(30, true)).originals, 0);
  console.log('PASS retention preview, deletion, cascade and retry');
}
