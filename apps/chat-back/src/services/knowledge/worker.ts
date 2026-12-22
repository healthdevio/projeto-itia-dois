import { createHash } from 'node:crypto';
import { getPool } from '../../db/client.js';
import { embeddingModel } from '../../../../packages/knowledge/embeddings/nvidia-embeddings.js';
import {
  extractDocumentText,
  validateDocumentFile,
} from './document-extractor.js';
import type { knowledgeUploads } from '../../../../packages/knowledge/src/db/schema.js';
import { readFile } from 'node:fs/promises';
import { resolve, isAbsolute } from 'node:path';
import { ServiceUnavailableException } from '@nestjs/common';
type Job = typeof knowledgeUploads.$inferSelect;
export function pathFor(tenant: string, host: string, id: string) {
  const dir = process.env.KNOWLEDGE_UPLOAD_DIR?.trim();
  if (
    (process.env.NODE_ENV === 'production' && (!dir || !isAbsolute(dir))) ||
    ![tenant, host, id].every((x) => /^[a-zA-Z0-9_-]+$/.test(x))
  )
    throw new ServiceUnavailableException('Armazenamento indisponível.');
  return resolve(dir || './knowledge-uploads', tenant, host, id + '.bin');
}
export function digest(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}
export function transient(e: unknown) {
  return (
    e instanceof Error &&
    (/HTTP (408|429|5\d\d)|fetch failed|timeout|ECONN|temporar/i.test(
      e.message,
    ) ||
      e.name === 'TimeoutError')
  );
}
export async function nextJob() {
  const pool = getPool();
  await pool.query(`update knowledge_uploads set status='failed',failure_message='Processamento interrompido. Limite de tentativas atingido.',metadata=metadata||'{"stage":"failed","retry":false}'::jsonb
 where status='processing' and attempts>=4 and updated_at<now()-interval '2 minutes' and metadata ? 'key'`);
  const {
    rows: [job],
  } = await pool.query<
    Pick<Job, 'id' | 'attempts' | 'filename' | 'sha256'> & {
      tenant_id: string;
      host_id: string;
      knowledge_base_id: string;
      release_id: string;
      mime_type: string;
      metadata: { key: string };
    }
  >(`
 update knowledge_uploads set status='processing',attempts=attempts+1,updated_at=now(),failure_message=null,metadata=metadata||jsonb_build_object('stage','extracting','started',now())
 where id=(select u.id from knowledge_uploads u join knowledge_hosts h on h.base_id=u.knowledge_base_id and h.host_id=u.host_id and h.tenant_id=u.tenant_id
 join knowledge_bases b on b.id=h.base_id and b.scope='host' and b.host_id=h.host_id
 join knowledge_drafts d on d.base_id=h.base_id and d.release_id=u.release_id
 where u.metadata ? 'key' and attempts<4 and ((u.status='received' and u.updated_at<=now()) or (u.status='processing' and u.updated_at<now()-interval '2 minutes'))
 order by u.created_at limit 1 for update of u skip locked) returning *`);
  if (!job) return false;
  const update = (changes: string, params: unknown[] = []) =>
    pool.query(
      'update knowledge_uploads set ' +
        (changes.includes('updated_at=') ? '' : 'updated_at=now(),') +
        changes +
        " where id=$1 and attempts=$2 and status='processing'",
      [job.id, job.attempts, ...params],
    );
  const heartbeat = setInterval(() => {
    void pool
      .query(
        "update knowledge_uploads set updated_at=now() where id=$1 and attempts=$2 and status='processing' and (metadata->>'started')::timestamptz>now()-interval '60 minutes'",
        [job.id, job.attempts],
      )
      .catch(() => undefined);
  }, 20000);
  let extracting = false;
  try {
    const bytes = await readFile(pathFor(job.tenant_id, job.host_id, job.id));
    if (digest(bytes) !== job.sha256) throw new Error('Original alterado');
    extracting = true;
    const type = validateDocumentFile(job.filename, job.mime_type, bytes);
    const extracted = await extractDocumentText(type, bytes);
    if (extracted.text.length > 500000 || extracted.text.includes('\0'))
      throw new Error('Texto inválido ou acima de 500 mil caracteres.');
    extracting = false;
    if (
      !(await update(`metadata=metadata||'{"stage":"embedding"}'::jsonb`))
        .rowCount
    )
      return true;
    const model = embeddingModel();
    const mismatch = await pool.query(
      `select 1 from knowledge_documents d
       join knowledge_base_releases r on r.id = d.release_id
       where d.release_id is not null and r.knowledge_base_id = $2
         and r.status <> 'superseded'
         and d.metadata->'__omnia_knowledge_ingestion'->>'embeddingModel' is distinct from $1
       limit 1`,
      [model, job.knowledge_base_id],
    );
    if (mismatch.rowCount) throw new Error('Modelo incompatível');
    const { processReleaseDocuments } =
      await import('../../../../packages/knowledge/ingestion/release-pipeline.js');
    await processReleaseDocuments(job.knowledge_base_id, job.release_id, [
      {
        attempt: { id: job.id, number: job.attempts },
        sourceKey: job.metadata.key,
        sourceVersion: job.sha256,
        role: 'complementary',
        title: job.filename,
        source: 'upload://' + job.id,
        sourceBytes: Buffer.from(extracted.text),
        sourcePageStarts: extracted.pageStarts,
        metadata: {
          uploadId: job.id,
          originalFilename: job.filename,
          originalMimeType: job.mime_type,
          originalSha256: job.sha256,
          pageCount: extracted.pageCount,
          fileType: type,
          extractorVersion: 'v1',
        },
      },
    ]);
  } catch (e) {
    const retry = transient(e) && job.attempts < 4;
    const automatic = retry && job.attempts < 3;
    const message =
      extracting && e instanceof Error
        ? e.message
        : transient(e)
          ? 'Serviço de indexação temporariamente indisponível.'
          : 'Falha na indexação. Verifique o original, o modelo e a dimensão dos vetores.';
    await update(
      `status=$3,failure_message=$4,metadata=metadata||$5::jsonb, updated_at=now()+($6::int * interval '1 second')`,
      [
        automatic ? 'received' : 'failed',
        message,
        JSON.stringify({ retry, stage: automatic ? 'queued' : 'failed' }),
        retry ? 5 * 2 ** job.attempts : 0,
      ],
    );
  } finally {
    clearInterval(heartbeat);
  }
  return true;
}
