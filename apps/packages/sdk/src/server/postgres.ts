import { randomUUID, createHash } from 'node:crypto';
import type { Action, ActionStore } from './index.js';
import {
  HostIntegrationError,
  type HostToolOutput,
  type HostPrincipal,
} from '../host/index.js';

export interface Transaction {
  query(
    sql: string,
    values?: unknown[],
  ): Promise<{ rows: Record<string, unknown>[] }>;
  release(): void;
}
const hash = (items: unknown[]) =>
  createHash('sha256').update(JSON.stringify(items)).digest('hex');
const owner = (p: HostPrincipal) =>
  hash([p.integration_id, p.host_id, p.tenant_id, p.user_id, p.session_id]);
function denied(): never {
  throw new HostIntegrationError('forbidden', 'Invalid action');
}

export function postgresActions(pool: { connect(): Promise<Transaction> }) {
  async function transaction<T>(run: (tx: Transaction) => Promise<T>) {
    const tx = await pool.connect();
    try {
      await tx.query('BEGIN');
      await tx.query("SET LOCAL statement_timeout = '5s'");
      const value = await run(tx);
      await tx.query('COMMIT');
      return value;
    } catch (err) {
      await tx.query('ROLLBACK');
      throw err;
    } finally {
      tx.release();
    }
  }
  const store: ActionStore<Transaction> = {
    propose(a) {
      const key = hash([
        owner(a.principal),
        a.call.context.conversation_id,
        a.call.id,
      ]);
      return transaction(async (tx) => {
        const row = (
          await tx.query(
            'INSERT INTO omnia_actions (id,owner_hash,call_key,action) VALUES ($1,$2,$3,$4) ON CONFLICT(call_key) DO UPDATE SET call_key=excluded.call_key WHERE omnia_actions.action=excluded.action RETURNING status, expires_at>clock_timestamp() AS live',
            [randomUUID(), owner(a.principal), key, JSON.stringify(a)],
          )
        ).rows[0];
        if (!row || (!row.live && row.status === 'pending')) return denied();
        return {
          status: String(row.status),
          confirmation_required: row.status === 'pending',
        };
      });
    },
    decide(p, id, confirm, run) {
      return transaction(async (tx) => {
        const row = (
          await tx.query(
            'SELECT action,status,result FROM omnia_actions WHERE id=$1 AND owner_hash=$2 AND expires_at>clock_timestamp() FOR UPDATE',
            [id, owner(p)],
          )
        ).rows[0];
        if (!row) return denied();
        if (row.status !== 'pending') return row.result as HostToolOutput;
        const a = row.action as Action;
        const result: {
          status: string;
          resource?: string;
          data?: HostToolOutput;
        } = confirm
          ? {
              status: 'completed',
              resource: a.resource,
              data: await run(a, tx),
            }
          : { status: 'cancelled' };
        await tx.query(
          'UPDATE omnia_actions SET status=$2,result=$3 WHERE id=$1',
          [id, result.status, JSON.stringify(result)],
        );
        return result;
      });
    },
  };
  return {
    ...store,
    pending: (p: HostPrincipal) =>
      transaction(
        async (tx) =>
          (
            await tx.query(
              "SELECT id,action->>'summary' AS summary,expires_at FROM omnia_actions WHERE owner_hash=$1 AND status='pending' AND expires_at>now() ORDER BY expires_at LIMIT 20",
              [owner(p)],
            )
          ).rows as Array<{ id: string; summary: string; expires_at: Date }>,
      ),
  };
}
