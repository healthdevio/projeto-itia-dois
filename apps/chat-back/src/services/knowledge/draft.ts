import type { PoolClient } from 'pg';
import { randomUUID } from 'node:crypto';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { getPool } from '../../db/client.js';

export type Scope = {
  tenant: string;
  host: string;
  actor: string;
  role: 'admin' | 'editor' | 'viewer';
  registryHost: string | null;
};
export async function transaction<T>(fn: (c: PoolClient) => Promise<T>) {
  const c = await getPool().connect();
  try {
    await c.query('BEGIN');
    const result = await fn(c);
    await c.query('COMMIT');
    return result;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
export async function audit(
  c: PoolClient,
  s: Scope,
  action: string,
  id: string,
) {
  await c.query(
    'insert into knowledge_actions(actor,tenant_id,host_id,action,resource) values($1,$2,$3,$4,$5)',
    [s.actor, s.tenant, s.host, action, id],
  );
}
export async function base(c: PoolClient, s: Scope) {
  const {
    rows: [row],
  } = await c.query<{ id: string }>(
    `select b.id from knowledge_hosts h join knowledge_bases b on b.id=h.base_id and b.host_id=h.host_id
 where h.tenant_id=$1 and h.host_id=$2 and b.scope='host' for update of b`,
    [s.tenant, s.host],
  );
  if (!row) throw new NotFoundException('Sistema não encontrado.');
  return row.id;
}
export async function draft(c: PoolClient, s: Scope) {
  const baseId = await base(c, s);
  const {
    rows: [active],
  } = await c.query<{ id: string }>(
    "select id from knowledge_base_releases where knowledge_base_id=$1 and status='published'",
    [baseId],
  );
  const {
    rows: [existing],
  } = await c.query<{ id: string; parent_id: string | null; status: string }>(
    `select r.id,d.parent_id,r.status from knowledge_drafts d join knowledge_base_releases r on r.id=d.release_id where d.base_id=$1 for update of r`,
    [baseId],
  );
  if (existing) {
    if (
      existing.status !== 'building' ||
      existing.parent_id !== (active?.id ?? null)
    )
      throw new ConflictException(
        'Versão congelada ou desatualizada. Atualize o painel.',
      );
    return { baseId, id: existing.id };
  }
  const id = randomUUID();
  await c.query(
    'insert into knowledge_base_releases(id,knowledge_base_id,version) values($1,$2,$3)',
    [id, baseId, 'painel-' + id],
  );
  await c.query(
    'insert into knowledge_drafts(base_id,release_id,parent_id) values($1,$2,$3)',
    [baseId, id, active?.id ?? null],
  );
  if (active) {
    await c.query(
      `insert into knowledge_documents(knowledge_base_id,release_id,source_key,role,source_version,content_hash,title,source,content,metadata)
 select knowledge_base_id,$1,source_key,role,source_version,content_hash,title,source,content,metadata from knowledge_documents where release_id=$2 and knowledge_base_id=$3`,
      [id, active.id, baseId],
    );
    await c.query(
      `insert into knowledge_chunks(document_id,chunk_index,content,metadata,embedding)
 select n.id,k.chunk_index,k.content,k.metadata,k.embedding from knowledge_chunks k join knowledge_documents o on o.id=k.document_id
 join knowledge_documents n on n.source_key=o.source_key and n.release_id=$1 where o.release_id=$2`,
      [id, active.id],
    );
  }
  return { baseId, id };
}
export async function source(
  c: PoolClient,
  release: string,
  documentId: string,
) {
  const {
    rows: [doc],
  } = await c.query<{ id: string; source_key: string }>(
    `select n.id,n.source_key from knowledge_drafts d join knowledge_documents n on n.release_id=d.release_id
 join knowledge_documents o on o.source_key=n.source_key and o.release_id in (d.parent_id,d.release_id)
 where d.release_id=$1 and o.id=$2 and (o.id=n.id or o.source_version=n.source_version)`,
    [release, documentId],
  );
  if (!doc)
    throw new NotFoundException('Documento não encontrado nesta versão.');
  const pending = await c.query(
    `select from knowledge_uploads where release_id=$1 and metadata->>'key'=$2 and status<>'ready' and metadata->>'stage'<>'discarded'`,
    [release, doc.source_key],
  );
  if (pending.rowCount)
    throw new ConflictException(
      'Há uma alteração pendente para este documento.',
    );
  return doc;
}
