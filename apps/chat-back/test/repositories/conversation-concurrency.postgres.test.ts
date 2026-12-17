import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { it } from 'node:test';
import { getPool } from '../../src/db/client.js';
import {
  getOrCreateActiveConversation,
  rotateConversation,
} from '../../src/repositories/conversation-repository.js';

const enabled =
  process.env.POSTGRES_INTEGRATION_TESTS === '1' &&
  Boolean(process.env.DATABASE_URL);

it(
  'serializa criação e rotações concorrentes no PostgreSQL real',
  { skip: !enabled },
  async () => {
    const userId = `conversation-concurrency-test-${randomUUID()}`;
    const pool = getPool();

    try {
      const initial = await Promise.all(
        Array.from({ length: 12 }, () => getOrCreateActiveConversation(userId)),
      );
      const initialIds = new Set(initial.map(({ id }) => id));
      assert.equal(initialIds.size, 1);

      const preservedConversationId = initial[0]!.id;
      await pool.query(
        `INSERT INTO messages
          (conversation_id, message_id, role, content, origin, date)
         VALUES ($1, $2, 'user', 'integration history', 'test', now())`,
        [preservedConversationId, randomUUID()],
      );

      const rotations = await Promise.all(
        Array.from({ length: 8 }, () => rotateConversation(userId)),
      );
      assert.equal(new Set(rotations.map(({ id }) => id)).size, 8);

      const state = await pool.query<{
        active_count: string;
        total_count: string;
      }>(
        `SELECT count(*) FILTER (WHERE is_active)::text AS active_count,
                count(*)::text AS total_count
         FROM conversations WHERE user_id = $1`,
        [userId],
      );
      assert.equal(state.rows[0]?.active_count, '1');
      assert.equal(state.rows[0]?.total_count, '9');

      const preserved = await pool.query(
        `SELECT content FROM messages WHERE conversation_id = $1`,
        [preservedConversationId],
      );
      assert.equal(preserved.rows[0]?.content, 'integration history');
    } finally {
      await pool.query('DELETE FROM conversations WHERE user_id = $1', [
        userId,
      ]);
    }
  },
);
