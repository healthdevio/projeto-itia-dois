import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { ConversationState, MessageRole } from '../models/conversation.js';
export const adminAccounts = pgTable(
  'admin_accounts',
  {
    login: text('login').primaryKey(),
    id: text('id').notNull().unique(),
    tenant: text('tenant').notNull(),
    role: text('role').notNull(),
    passwordHash: text('password_hash').notNull(),
    disabled: boolean('disabled').notNull().default(false),
  },
  (t) => [check('admin_role', sql`${t.role} in ('admin','editor','viewer')`)],
);
export const adminSessions = pgTable(
  'admin_sessions',
  {
    digest: text('digest').primaryKey(),
    accountId: text('account_id')
      .notNull()
      .references(() => adminAccounts.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    index('admin_session_expiry').on(t.expiresAt),
    index('admin_session_account').on(t.accountId),
  ],
);
export const adminLoginAttempts = pgTable(
  'admin_login_attempts',
  {
    bucket: text('bucket').primaryKey(),
    attempts: integer('attempts').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('admin_attempt_expiry').on(t.expiresAt)],
);
export const embedUsage = pgTable(
  'embed_usage',
  {
    scope: text('scope').notNull(),
    bucket: timestamp('bucket', { withTimezone: true }).notNull(),
    requests: integer('requests').notNull(),
  },
  (table) => [primaryKey({ columns: [table.bucket, table.scope] })],
);
export const embedReceipts = pgTable(
  'embed_receipts',
  {
    digest: text('digest').primaryKey(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [index('embed_receipts_expiry').on(table.expiresAt)],
);
export const conversations = pgTable(
  'conversations',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    state: text('state').$type<ConversationState>().notNull().default('idle'),
    isActive: boolean('is_active').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('conversations_user_single_active_idx')
      .on(table.userId, table.isActive)
      .where(sql`${table.isActive} = true`),
    index('conversations_user_updated_at_idx').on(
      table.userId,
      table.updatedAt,
    ),
  ],
);
export const messages = pgTable(
  'messages',
  {
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    messageId: text('message_id').notNull(),
    role: text('role').$type<MessageRole>().notNull(),
    content: text('content').notNull(),
    origin: text('origin').notNull(),
    metadata: text('metadata'),
    date: timestamp('date', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.conversationId, table.messageId] }),
    index('messages_conversation_date_idx').on(
      table.conversationId,
      table.date,
    ),
    check('messages_role_check', sql`${table.role} in ('user', 'assistant')`),
  ],
);
export const suggestions = pgTable(
  'suggestions',
  {
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    suggestionId: text('suggestion_id').notNull(),
    text: text('text').notNull(),
    position: integer('position').notNull(),
    date: timestamp('date', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.conversationId, table.suggestionId] }),
    index('suggestions_conversation_position_idx').on(
      table.conversationId,
      table.position,
    ),
  ],
);
export const memories = pgTable(
  'memories',
  {
    id: text('id').primaryKey().notNull(),
    userId: text('user_id').notNull(),
    content: text('content').notNull(),
    category: text('category').notNull().default('geral'),
    importance: integer('importance').notNull().default(1),
    context: text('context'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('memories_user_id_idx').on(table.userId),
    index('memories_user_category_idx').on(table.userId, table.category),
  ],
);
export type ConversationRow = typeof conversations.$inferSelect;
export type MessageRow = typeof messages.$inferSelect;
export type SuggestionRow = typeof suggestions.$inferSelect;
export type MemoryRow = typeof memories.$inferSelect;
