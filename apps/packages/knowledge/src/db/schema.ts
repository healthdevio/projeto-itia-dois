import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  timestamp,
  jsonb,
  integer,
  primaryKey,
  foreignKey,
  vector,
  check,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export type KnowledgeBaseScope = 'global' | 'host';
export type KnowledgeReleaseStatus =
  'building' | 'validated' | 'published' | 'superseded' | 'failed';
export type KnowledgeDocumentRole =
  'mandatory_global_guidance' | 'complementary';

/** Chave canônica estável para a orientação global integral do Omnia. */
export const OMNIA_GLOBAL_GUIDANCE_SOURCE_KEY = 'omnia/global/core-guidance';

export const knowledgeBases = pgTable(
  'knowledge_bases',
  {
    id: uuid('id').defaultRandom().primaryKey(),

    name: text('name').notNull(),

    description: text('description'),

    // Nullable only to preserve pre-existing, not-yet-classified bases.
    // New inserts are required to provide a valid scope by the migration trigger.
    scope: text('scope').$type<KnowledgeBaseScope | null>(),

    // Host identifiers are stable text values such as `host_01`, not tenant IDs.
    hostId: text('host_id'),

    createdAt: timestamp('created_at', {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),

    updatedAt: timestamp('updated_at', {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      'knowledge_bases_scope_host_consistency_check',
      sql`${table.scope} is null or (${table.scope} = 'global' and ${table.hostId} is null) or (${table.scope} = 'host' and ${table.hostId} is not null and length(btrim(${table.hostId})) > 0)`,
    ),
    uniqueIndex('knowledge_bases_single_global_uq')
      .on(table.scope)
      .where(sql`${table.scope} = 'global'`),
    uniqueIndex('knowledge_bases_single_host_uq')
      .on(table.hostId)
      .where(sql`${table.scope} = 'host'`),
  ],
);

/**
 * Immutable snapshot boundary for one knowledge base. `published` is the
 * active release; the partial unique index permits at most one per base.
 */
export const knowledgeBaseReleases = pgTable(
  'knowledge_base_releases',
  {
    id: uuid('id').defaultRandom().primaryKey(),

    knowledgeBaseId: uuid('knowledge_base_id')
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: 'restrict' }),

    version: text('version').notNull(),

    status: text('status')
      .$type<KnowledgeReleaseStatus>()
      .notNull()
      .default('building'),

    manifestHash: text('manifest_hash'),

    createdAt: timestamp('created_at', {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),

    publishedAt: timestamp('published_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('knowledge_base_releases_id_base_uq').on(
      table.id,
      table.knowledgeBaseId,
    ),
    uniqueIndex('knowledge_base_releases_base_version_uq').on(
      table.knowledgeBaseId,
      table.version,
    ),
    uniqueIndex('knowledge_base_releases_single_published_uq')
      .on(table.knowledgeBaseId)
      .where(sql`${table.status} = 'published'`),
    check(
      'knowledge_base_releases_version_nonempty_check',
      sql`length(btrim(${table.version})) > 0`,
    ),
    check(
      'knowledge_base_releases_status_check',
      sql`${table.status} in ('building', 'validated', 'published', 'superseded', 'failed')`,
    ),
    check(
      'knowledge_base_releases_manifest_hash_check',
      sql`${table.manifestHash} is null or ${table.manifestHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'knowledge_base_releases_published_at_check',
      sql`(${table.status} in ('published', 'superseded') and ${table.publishedAt} is not null) or (${table.status} in ('building', 'validated', 'failed') and ${table.publishedAt} is null)`,
    ),
  ],
);

export const knowledgeDocuments = pgTable(
  'knowledge_documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),

    knowledgeBaseId: uuid('knowledge_base_id')
      .notNull()
      .references(() => knowledgeBases.id, {
        onDelete: 'cascade',
      }),

    // Null is retained for legacy documents; new versioned documents must set it.
    releaseId: uuid('release_id'),

    // Stable identity across releases; uniqueness is scoped to each release.
    sourceKey: text('source_key'),

    role: text('role').$type<KnowledgeDocumentRole | null>(),

    sourceVersion: text('source_version'),

    /** SHA-256 of the original source bytes, before parsing or chunking. */
    contentHash: text('content_hash'),

    title: text('title').notNull(),

    source: text('source'),

    content: text('content').notNull(),

    metadata: jsonb('metadata'),

    createdAt: timestamp('created_at', {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),

    updatedAt: timestamp('updated_at', {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: 'knowledge_documents_release_base_fk',
      columns: [table.releaseId, table.knowledgeBaseId],
      foreignColumns: [
        knowledgeBaseReleases.id,
        knowledgeBaseReleases.knowledgeBaseId,
      ],
    }).onDelete('restrict'),
    uniqueIndex('knowledge_documents_release_source_key_uq')
      .on(table.releaseId, table.sourceKey)
      .where(
        sql`${table.releaseId} is not null and ${table.sourceKey} is not null`,
      ),
    uniqueIndex('knowledge_documents_release_mandatory_guidance_uq')
      .on(table.releaseId)
      .where(
        sql`${table.releaseId} is not null and ${table.role} = 'mandatory_global_guidance'`,
      ),
    check(
      'knowledge_documents_release_metadata_check',
      sql`${table.releaseId} is null or (${table.sourceKey} is not null and length(btrim(${table.sourceKey})) > 0 and ${table.role} is not null and ${table.role} in ('mandatory_global_guidance', 'complementary') and ${table.sourceVersion} is not null and length(btrim(${table.sourceVersion})) > 0 and ${table.contentHash} is not null and ${table.contentHash} ~ '^[0-9a-f]{64}$')`,
    ),
    check(
      'knowledge_documents_mandatory_source_key_check',
      sql`${table.role} is distinct from 'mandatory_global_guidance' or ${table.sourceKey} = ${sql.raw(`'${OMNIA_GLOBAL_GUIDANCE_SOURCE_KEY}'`)}`,
    ),
  ],
);

export const knowledgeChunks = pgTable(
  'knowledge_chunks',
  {
    id: uuid('id').defaultRandom().primaryKey(),

    documentId: uuid('document_id')
      .notNull()
      .references(() => knowledgeDocuments.id, {
        onDelete: 'cascade',
      }),

    content: text('content').notNull(),

    chunkIndex: integer('chunk_index').notNull(),

    metadata: jsonb('metadata'),

    embedding: vector('embedding', { dimensions: 2048 }),

    createdAt: timestamp('created_at', {
      withTimezone: true,
    })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    uniqueIndex('knowledge_chunks_document_index_uq').on(
      table.documentId,
      table.chunkIndex,
    ),
    check(
      'knowledge_chunks_index_nonnegative_check',
      sql`${table.chunkIndex} >= 0`,
    ),
    // Índice HNSW em halfvec; ver docs/backend/knowledge-similarity-search.md.
    index('knowledge_chunks_embedding_halfvec_hnsw_idx')
      .using(
        'hnsw',
        sql`(${table.embedding}::halfvec(2048)) halfvec_cosine_ops`,
      )
      .with({ m: 16, ef_construction: 64 }),
  ],
);

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  externalId: text('external_id').notNull().unique(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),

  createdAt: timestamp('created_at', {
    withTimezone: true,
  })
    .defaultNow()
    .notNull(),

  updatedAt: timestamp('updated_at', {
    withTimezone: true,
  })
    .defaultNow()
    .notNull(),
});

export const permissions = pgTable('permissions', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull().unique(),
  description: text('description'),

  createdAt: timestamp('created_at', {
    withTimezone: true,
  })
    .defaultNow()
    .notNull(),

  updatedAt: timestamp('updated_at', {
    withTimezone: true,
  })
    .defaultNow()
    .notNull(),
});

export const userPermissions = pgTable(
  'user_permissions',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    permissionId: uuid('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({
      columns: [table.userId, table.permissionId],
    }),
  ],
);

export const userTokens = pgTable('user_tokens', {
  id: uuid('id').defaultRandom().primaryKey(),

  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),

  token: text('token').notNull().unique(),

  createdAt: timestamp('created_at', {
    withTimezone: true,
  })
    .defaultNow()
    .notNull(),

  updatedAt: timestamp('updated_at', {
    withTimezone: true,
  })
    .defaultNow()
    .notNull(),
});

export const chatHistory = pgTable('chat_history', {
  id: uuid('id').defaultRandom().primaryKey(),

  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),

  role: text('role').notNull(),

  content: text('content').notNull(),

  createdAt: timestamp('created_at', {
    withTimezone: true,
  })
    .defaultNow()
    .notNull(),
});

export const apiIntegrations = pgTable('api_integrations', {
  id: uuid('id').defaultRandom().primaryKey(),

  name: text('name').notNull(),

  baseUrl: text('base_url').notNull(),

  apiKey: text('api_key'),

  description: text('description'),

  createdAt: timestamp('created_at', {
    withTimezone: true,
  })
    .defaultNow()
    .notNull(),

  updatedAt: timestamp('updated_at', {
    withTimezone: true,
  })
    .defaultNow()
    .notNull(),
});
