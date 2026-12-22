import { rm, stat } from 'node:fs/promises';
import { dirname, isAbsolute } from 'node:path';
import { transaction } from '../services/knowledge/draft.js';
import { pathFor } from '../services/knowledge/worker.js';

// Maintenance job across the deployment. Never accept options from an HTTP request.
export async function retainWidgetData(days: number, apply = false) {
  if (!Number.isInteger(days) || days < 1 || days > 3650)
    throw new Error('Invalid retention period');
  const root = process.env.KNOWLEDGE_UPLOAD_DIR?.trim();
  if (!root || !isAbsolute(root) || !(await stat(root)).isDirectory())
    throw new Error('Invalid upload directory');
  return transaction(async (db) => {
    const counts: Record<string, number> = {};
    const cutoff = "now() - $1::int * interval '1 day'";
    for (const [table, filter] of Object.entries({
      conversations: `user_id like 'registry:%' and updated_at < ${cutoff}`,
      memories: `user_id like 'registry:%' and updated_at < ${cutoff}`,
      knowledge_actions: `created_at < ${cutoff}`,
      embed_receipts: 'expires_at < now()',
      embed_usage: "bucket < now() - interval '2 minutes'",
    })) {
      const batch = `select ctid from ${table} where ${filter} limit 500 for update skip locked`;
      const result = await db.query(
        apply ? `delete from ${table} where ctid in (${batch})` : batch,
        filter.includes('$1') ? [days] : [],
      );
      counts[table] = result.rowCount ?? 0;
    }
    const uploads = await db.query<{
      id: string;
      tenant_id: string;
      host_id: string;
    }>(
      `select id,tenant_id,host_id from knowledge_uploads u
       where updated_at < ${cutoff} and metadata ? 'key'
       and not (metadata ? 'originalRemoved')
       and (status='ready' or (status='failed' and metadata->>'stage'='discarded'))
       and not exists (select from knowledge_drafts d where d.release_id=u.release_id)
       order by updated_at limit 100 for update skip locked`,
      [days],
    );
    counts.originals = uploads.rows.length;
    if (apply)
      for (const row of uploads.rows) {
        // Never unlink an arbitrary storage_key. Missing files are safe on retry after a rollback.
        const path = pathFor(row.tenant_id, row.host_id, row.id);
        await stat(dirname(path));
        await db.query('delete from knowledge_requests where upload_id=$1', [
          row.id,
        ]);
        await db.query(
          `update knowledge_uploads set filename='[removed]', failure_message=null,
         idempotency_key='removed:'||id::text,
         metadata=jsonb_build_object('key',metadata->>'key','stage',metadata->>'stage','originalRemoved',true)
         where id=$1`,
          [row.id],
        );
        await rm(path, { force: true });
      }
    return counts;
  });
}
