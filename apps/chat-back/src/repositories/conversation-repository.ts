import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { getDatabase } from '../db/client.js';
import { conversations, messages } from '../db/schema.js';
import type {
  Conversation,
  ConversationMessage,
  ConversationState,
  ConversationView,
  MessageRole,
} from '../models/conversation.js';
import {
  canTransition,
  normalizeConversationState,
  InvalidStateTransitionError,
} from '../models/conversation-state.js';
import type { Message } from '../models/message.js';
const HISTORY_LIMIT = 20;
const LEGACY_USER_ID = 'legacy';
const ACTIVE_CONVERSATION_INDEX = 'conversations_user_single_active_idx';
type DB = ReturnType<typeof getDatabase>;
export function isUniqueViolation(
  error: unknown,
  constraint?: string,
): boolean {
  const seen = new Set<object>();
  let current = error;

  while (typeof current === 'object' && current !== null) {
    if (seen.has(current)) return false;
    seen.add(current);

    if (
      'code' in current &&
      current.code === '23505' &&
      (!constraint ||
        ('constraint' in current && current.constraint === constraint))
    ) {
      return true;
    }
    if (!('cause' in current)) return false;
    current = current.cause;
  }

  return false;
}
function toConversationMessage(
  row: typeof messages.$inferSelect,
): ConversationMessage {
  return {
    message_id: row.messageId,
    message: row.content,
    date: row.date.toISOString(),
    metadata: row.metadata ?? undefined,
    origin: row.origin,
    role: row.role,
  };
}
async function loadMessages(
  conversationId: string,
  db: DB = getDatabase(),
): Promise<ConversationMessage[]> {
  const rows = await db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, conversationId))
    .orderBy(asc(messages.date), asc(messages.messageId));
  return rows.map(toConversationMessage);
}
export async function loadHistory(
  userId: string,
  limit: number,
  db: DB = getDatabase(),
): Promise<Conversation[]> {
  const rows = await db
    .select()
    .from(conversations)
    .where(
      and(eq(conversations.userId, userId), eq(conversations.isActive, false)),
    )
    .orderBy(desc(conversations.updatedAt))
    .limit(limit);
  if (rows.length === 0) return [];

  const conversationIds = rows.map((row) => row.id);
  const messageRows = await db
    .select()
    .from(messages)
    .where(inArray(messages.conversationId, conversationIds))
    .orderBy(asc(messages.date), asc(messages.messageId));

  const messagesByConversation = new Map<string, ConversationMessage[]>();
  for (const msgRow of messageRows) {
    const mapped = toConversationMessage(msgRow);
    const bucket = messagesByConversation.get(msgRow.conversationId);
    if (bucket) {
      bucket.push(mapped);
    } else {
      messagesByConversation.set(msgRow.conversationId, [mapped]);
    }
  }

  return rows.map((row) => ({
    id: row.id,
    state: normalizeConversationState(row.state),
    messages: messagesByConversation.get(row.id) ?? [],
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  }));
}
async function buildView(
  active: Conversation,
  userId: string,
  historyLimit = HISTORY_LIMIT,
): Promise<ConversationView> {
  const history = await loadHistory(userId, historyLimit);
  return {
    id: active.id,
    state: active.state,
    messages: active.messages,
    active_conversation: active,
    history,
  };
}
async function hydrate(
  row: typeof conversations.$inferSelect,
): Promise<Conversation> {
  return {
    id: row.id,
    state: normalizeConversationState(row.state),
    messages: await loadMessages(row.id),
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}
async function findActive(
  userId: string,
  db: DB = getDatabase(),
): Promise<Conversation | null> {
  const rows = await db
    .select()
    .from(conversations)
    .where(
      and(eq(conversations.userId, userId), eq(conversations.isActive, true)),
    )
    .limit(1);
  if (rows.length === 0) return null;
  return hydrate(rows[0]);
}

async function lockConversationOwner(
  tx: Parameters<Parameters<DB['transaction']>[0]>[0],
  userId: string,
): Promise<void> {
  // Transaction-scoped PostgreSQL lock: serializes this user's conversation
  // mutations across processes and replicas, including the empty-active case.
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${userId}, 0))`,
  );
}

export async function getOrCreateActiveConversation(
  userId: string,
): Promise<Conversation> {
  const db = getDatabase();
  let created = false;
  let row: typeof conversations.$inferSelect | undefined;
  try {
    row = await db.transaction(async (tx) => {
      await lockConversationOwner(tx, userId);
      const activeRows = await tx
        .select()
        .from(conversations)
        .where(
          and(
            eq(conversations.userId, userId),
            eq(conversations.isActive, true),
          ),
        )
        .limit(1);
      if (activeRows[0]) return activeRows[0];

      const now = new Date();
      const id = randomUUID();
      await tx.insert(conversations).values({
        id,
        userId,
        state: 'idle',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
      created = true;
      return {
        id,
        userId,
        state: 'idle',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
    });
  } catch (error) {
    if (!isUniqueViolation(error, ACTIVE_CONVERSATION_INDEX)) throw error;
    const winner = await findActive(userId);
    if (winner) return winner;
    throw error;
  }
  if (!row) throw new Error('Transação não retornou conversa ativa');
  if (created) {
    return {
      id: row.id,
      state: normalizeConversationState(row.state),
      messages: [],
      created_at: row.createdAt.toISOString(),
      updated_at: row.updatedAt.toISOString(),
    };
  }
  return hydrate(row);
}
export async function getHistoryIds(
  userId: string,
  limit = HISTORY_LIMIT,
): Promise<string[]> {
  const rows = await getDatabase()
    .select({ id: conversations.id })
    .from(conversations)
    .where(
      and(eq(conversations.userId, userId), eq(conversations.isActive, false)),
    )
    .orderBy(desc(conversations.updatedAt))
    .limit(limit);
  return rows.map((row) => row.id);
}
export async function getConversationView(
  userId: string,
  historyLimit = HISTORY_LIMIT,
): Promise<ConversationView> {
  const active = await getOrCreateActiveConversation(userId);
  return buildView(active, userId, historyLimit);
}
export async function setConversationState(
  userId: string,
  state: ConversationState,
): Promise<void> {
  await getDatabase()
    .update(conversations)
    .set({ state, updatedAt: new Date() })
    .where(
      and(eq(conversations.userId, userId), eq(conversations.isActive, true)),
    );
}
export async function transitionConversationState(
  userId: string,
  to: ConversationState,
): Promise<void> {
  const active = await getOrCreateActiveConversation(userId);
  if (!canTransition(active.state, to)) {
    throw new InvalidStateTransitionError(active.state, to);
  }
  await setConversationState(userId, to);
}
export async function appendMessage(
  message: Message,
  role: MessageRole,
  conversationId: string,
): Promise<ConversationMessage> {
  const db = getDatabase();
  const date = message.date ? new Date(message.date) : new Date();
  const row: typeof messages.$inferSelect = {
    conversationId,
    messageId: message.message_id,
    role,
    content: message.message,
    origin: message.origin,
    metadata: message.metadata ?? null,
    date,
  };
  await db.insert(messages).values(row).onConflictDoNothing();
  await db
    .update(conversations)
    .set({ updatedAt: new Date() })
    .where(eq(conversations.id, conversationId));
  return toConversationMessage(row);
}
export async function rotateConversation(
  userId: string,
  db: DB = getDatabase(),
): Promise<Conversation> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const now = new Date();
    const id = randomUUID();
    try {
      await db.transaction(async (tx) => {
        await lockConversationOwner(tx, userId);
        await tx
          .update(conversations)
          .set({ isActive: false, state: 'idle', updatedAt: now })
          .where(
            and(
              eq(conversations.userId, userId),
              eq(conversations.isActive, true),
            ),
          );
        await tx.insert(conversations).values({
          id,
          userId,
          state: 'idle',
          isActive: true,
          createdAt: now,
          updatedAt: now,
        });
      });
      return {
        id,
        state: 'idle',
        messages: [],
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
      };
    } catch (error) {
      if (
        attempt === 0 &&
        isUniqueViolation(error, ACTIVE_CONVERSATION_INDEX)
      ) {
        continue;
      }
      throw error;
    }
  }
  throw new Error('Não foi possível concluir a rotação da conversa');
}
export const legacyUserId = LEGACY_USER_ID;
