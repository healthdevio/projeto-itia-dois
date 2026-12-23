import { dailyLimit } from './account.js';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import {
  transaction,
  audit,
  base,
  draft,
  source,
  type Scope,
} from './draft.js';
import { pathFor, nextJob, digest } from './worker.js';

export interface UploadFileInput {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
}
const conflict = () =>
  new ConflictException(
    'A versão mudou ou há processamento pendente. Atualize o painel.',
  );
const missing = () => new NotFoundException('Documento não encontrado.');
@Injectable()
export class KnowledgeUploadService {
  private timer?: NodeJS.Timeout;
  private running = false;
  onModuleInit() {
    if (
      process.env.DATABASE_URL &&
      (process.env.KNOWLEDGE_MEMBERS || process.env.ADMIN_PANEL_ORIGIN)
    )
      this.timer = setInterval(() => {
        if (this.running) return;
        this.running = true;
        void nextJob()
          .catch(() => console.error('Fila Knowledge indisponível'))
          .finally(() => {
            this.running = false;
          });
      }, 2000);
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  async upload(s: Scope, file: UploadFileInput, key: string, replace?: string) {
    if (
      replace !== undefined &&
      !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(replace)
    )
      throw new BadRequestException('Documento inválido.');
    if (!file || !key || !/^[a-zA-Z0-9_-]{16,128}$/.test(key))
      throw new BadRequestException('Envie um arquivo e uma chave válida.');
    const filename = file.originalname;
    if (
      !filename ||
      filename.length > 180 ||
      /[\\/\p{Cc}]/u.test(filename) ||
      filename.lastIndexOf('.') < 1
    )
      throw new BadRequestException('Nome de arquivo inválido.');
    if (file.buffer.length > 20 * 1024 * 1024)
      throw new HttpException('Arquivo acima de 20 MiB.', 413);
    const hash = digest(file.buffer);
    const fingerprint = hash + ':' + (replace ?? '');
    return transaction(async (c) => {
      const b = await base(c, s);
      const prior = await c.query<{ fingerprint: string; upload_id: string }>(
        'select * from knowledge_requests where base_id=$1 and request_key=$2',
        [b, key],
      );
      if (prior.rows[0]) {
        if (prior.rows[0].fingerprint !== fingerprint) throw conflict();
        return { id: prior.rows[0].upload_id };
      }
      const remember = async (id: string) => {
        await c.query('insert into knowledge_requests values($1,$2,$3,$4)', [
          b,
          key,
          fingerprint,
          id,
        ]);
        return { id };
      };
      const duplicate = await c.query<{ id: string; key: string }>(
        `select u.id,u.metadata->>'key' as key from knowledge_uploads u
 where u.knowledge_base_id=$1 and u.tenant_id=$2 and u.sha256=$3 and (
 exists(select from knowledge_drafts where release_id=u.release_id and u.status<>'ready' and u.metadata->>'stage'<>'discarded')
 or exists(select from knowledge_documents d where d.release_id=coalesce((select release_id from knowledge_drafts where base_id=$1),(select id from knowledge_base_releases where knowledge_base_id=$1 and status='published')) and d.metadata->>'uploadId'=u.id::text)) limit 1`,
        [b, s.tenant, hash],
      );
      if (duplicate.rows[0] && !replace) return remember(duplicate.rows[0].id);
      const limit = dailyLimit();
      const quota = await c.query(
        "select count(*)::int as n from knowledge_uploads where knowledge_base_id=$1 and created_at>now()-interval '24 hours'",
        [b],
      );
      if (quota.rows[0].n >= limit)
        throw new HttpException('Limite diário de envios atingido.', 429);
      const { id: release } = await draft(c, s);
      const id = randomUUID();
      const sourceKey = replace
        ? (await source(c, release, replace)).source_key
        : 'uploads/' + id;
      if (duplicate.rows[0]) {
        if (duplicate.rows[0].key !== sourceKey) throw conflict();
        return remember(duplicate.rows[0].id);
      }
      const path = pathFor(s.tenant, s.host, id);
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      await writeFile(path, file.buffer, { flag: 'wx', mode: 0o600 });
      await c.query(
        `insert into knowledge_uploads(id,tenant_id,host_id,knowledge_base_id,release_id,storage_key,idempotency_key,sha256,filename,mime_type,byte_size,metadata)
 values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          id,
          s.tenant,
          s.host,
          b,
          release,
          s.tenant + '/' + s.host + '/' + id + '.bin',
          key,
          hash,
          filename,
          file.mimetype,
          file.buffer.length,
          JSON.stringify({ key: sourceKey, stage: 'queued', actor: s.actor }),
        ],
      );
      await audit(c, s, 'upload', id);
      return remember(id);
    });
  }
  async list(s: Scope, id?: string) {
    return transaction(async (c) => {
      const b = await base(c, s);
      const jobs = await c.query(
        `select u.id,u.filename,u.mime_type as "mimeType",u.byte_size as "byteSize",u.created_at as "createdAt",u.updated_at as "updatedAt",u.attempts,u.status,u.failure_message as "failureMessage",u.chunk_count as "chunkCount",u.extracted_pages as "extractedPages",u.release_id as "releaseId",u.document_id as "documentId",u.metadata->>'stage' as stage,u.metadata->'retry' as retry,r.status as publication
 from knowledge_uploads u left join knowledge_base_releases r on r.id=u.release_id where u.tenant_id=$1 and u.host_id=$2 and u.knowledge_base_id=$3 and ($4::uuid is null or u.id=$4) order by u.created_at desc`,
        [s.tenant, s.host, b, id ?? null],
      );
      if (id && !jobs.rowCount) throw missing();
      const releases = await c.query(
        `select r.id,r.version,r.status,r.published_at as "publishedAt",d.parent_id as parent from knowledge_base_releases r left join knowledge_drafts d on r.id=d.release_id where r.knowledge_base_id=$1 and (r.status='published' or d.release_id is not null)`,
        [b],
      );
      const docs = await c.query(
        `select id,title,source_key as key,source_version as version,release_id as release,case when exists(select from knowledge_uploads u where u.knowledge_base_id=$1
          and u.id::text=d.metadata->>'uploadId' and not (u.metadata ? 'originalRemoved'))
          then metadata->>'uploadId' end as original from knowledge_documents d where knowledge_base_id=$1 and release_id=any($2::uuid[]) order by title`,
        [b, releases.rows.map((r) => r.id)],
      );
      return { jobs: jobs.rows, documents: docs.rows, releases: releases.rows };
    });
  }
  async original(s: Scope, id: string) {
    const { jobs } = await this.list(s, id);
    const data = await readFile(pathFor(s.tenant, s.host, id)).catch(() => {
      throw missing();
    });
    return { data, filename: String(jobs[0].filename) };
  }
  async change(s: Scope, id: string, action: 'remove' | 'retry' | 'discard') {
    return transaction(async (c) => {
      const { id: r } = await draft(c, s);
      if (action === 'remove') {
        const doc = await source(c, r, id);
        await c.query(
          'update knowledge_uploads set document_id=null where document_id=$1 and release_id=$2',
          [doc.id, r],
        );
        await c.query('delete from knowledge_chunks where document_id=$1', [
          doc.id,
        ]);
        await c.query(
          'delete from knowledge_documents where id=$1 and release_id=$2',
          [doc.id, r],
        );
      } else {
        const res = await c.query(
          `update knowledge_uploads set status=$1,metadata=metadata||$2::jsonb,updated_at=now() where id=$3 and release_id=$4 and tenant_id=$5 and host_id=$6 and status='failed' and metadata->>'stage'='failed' and ($7 or (attempts<4 and metadata->>'retry'='true' and updated_at<=now()))`,
          [
            action === 'retry' ? 'received' : 'failed',
            JSON.stringify({
              stage: action === 'retry' ? 'queued' : 'discarded',
              retry: false,
            }),
            id,
            r,
            s.tenant,
            s.host,
            action === 'discard',
          ],
        );
        if (!res.rowCount) throw conflict();
      }
      await audit(c, s, action, id);
      return { id };
    });
  }

  async release(
    s: Scope,
    id: string,
    action: 'publish' | 'validate' | 'abandon',
  ) {
    if (s.role === 'viewer' || (action !== 'validate' && s.role !== 'admin'))
      throw new ForbiddenException();
    const b = await transaction(async (c) => {
      const bid = await base(c, s);
      const state = await c.query(
        `select r.status,d.parent_id is not distinct from (select id from knowledge_base_releases where knowledge_base_id=d.base_id and status='published') as fresh from knowledge_drafts d join knowledge_base_releases r on r.id=d.release_id where d.base_id=$1 and d.release_id=$2 for update of r`,
        [bid, id],
      );
      if (!state.rowCount) throw missing();
      if (action === 'abandon') {
        await c.query(
          "update knowledge_base_releases set status='failed' where id=$1",
          [id],
        );
        await c.query(
          'update knowledge_uploads set status=\'failed\',metadata=metadata||\'{"stage":"discarded","retry":false}\'::jsonb where release_id=$1 and status<>\'ready\'',
          [id],
        );
        await c.query('delete from knowledge_drafts where release_id=$1', [id]);
      } else if (
        !state.rows[0].fresh ||
        state.rows[0].status !==
          (action === 'publish' ? 'validated' : 'building')
      )
        throw conflict();
      await audit(c, s, action + '-requested', id);
      return bid;
    });
    try {
      if (action === 'validate')
        await (
          await import('../../../../packages/knowledge/ingestion/release-pipeline.js')
        ).validateKnowledgeRelease(id);
      if (action === 'publish')
        await (
          await import('../../../../packages/knowledge/rag/release-publisher.js')
        ).publishKnowledgeRelease(b, id, { draftHost: s.host });
    } catch {
      throw conflict();
    }
    return this.list(s);
  }
}
