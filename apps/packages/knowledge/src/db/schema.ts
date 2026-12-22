import { sql } from 'drizzle-orm';
import {
  pgTable,
  uuid,
  text,
  timestamp,
  jsonb,
  integer,
  bigint,
  unique,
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

export const knowledgeHosts = pgTable(
  'knowledge_hosts',
  {
    hostId: text('host_id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    name: text('name').notNull(),
    baseId: uuid('base_id')
      .notNull()
      .unique()
      .references(() => knowledgeBases.id),
  },
  (t) => [
    unique().on(t.tenantId, t.hostId, t.baseId),
    unique('knowledge_hosts_tenant_host_uq').on(t.tenantId, t.hostId),
  ],
);
export const knowledgeAgents = pgTable(
  'knowledge_agents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    hostId: text('host_id')
      .notNull()
      .references(() => knowledgeHosts.hostId),
    name: text('name').notNull(),
  },
  (t) => [
    unique().on(t.hostId, t.name),
    unique('knowledge_agents_id_host_uq').on(t.id, t.hostId),
  ],
);
/**
 * Configuração editorial de um agente, uma linha por agente e vinculada ao
 * tenant/host proprietários. As FKs compostas impedem que a configuração seja
 * associada a um agente ou tenant diferente do dono do host.
 */
export const knowledgeAgentConfigs = pgTable(
  'knowledge_agent_configs',
  {
    agentId: uuid('agent_id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    hostId: text('host_id').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    welcomeMessage: text('welcome_message').notNull(),
    widgetTitle: text('widget_title').notNull(),
    theme: text('theme')
      .$type<'auto' | 'light' | 'dark'>()
      .notNull()
      .default('auto'),
    customInstructions: text('custom_instructions').notNull().default(''),
    scope: text('scope').notNull().default(''),
    boundaries: text('boundaries').notNull().default(''),
    insufficientEvidenceMessage: text(
      'insufficient_evidence_message',
    ).notNull(),
    version: integer('version').notNull().default(1),
    updatedBy: text('updated_by'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'knowledge_agent_configs_agent_host_fk',
      columns: [table.agentId, table.hostId],
      foreignColumns: [knowledgeAgents.id, knowledgeAgents.hostId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'knowledge_agent_configs_tenant_host_fk',
      columns: [table.tenantId, table.hostId],
      foreignColumns: [knowledgeHosts.tenantId, knowledgeHosts.hostId],
    }).onDelete('restrict'),
    index('knowledge_agent_configs_tenant_host_idx').on(
      table.tenantId,
      table.hostId,
    ),
    check(
      'knowledge_agent_configs_theme_check',
      sql`${table.theme} in ('auto', 'light', 'dark')`,
    ),
    check(
      'knowledge_agent_configs_name_check',
      sql`length(btrim(${table.name})) between 1 and 80`,
    ),
    check(
      'knowledge_agent_configs_description_check',
      sql`length(${table.description}) <= 240`,
    ),
    check(
      'knowledge_agent_configs_welcome_check',
      sql`length(btrim(${table.welcomeMessage})) between 1 and 500`,
    ),
    check(
      'knowledge_agent_configs_widget_title_check',
      sql`length(btrim(${table.widgetTitle})) between 1 and 80`,
    ),
    check(
      'knowledge_agent_configs_custom_instructions_check',
      sql`length(${table.customInstructions}) <= 4000`,
    ),
    check(
      'knowledge_agent_configs_scope_check',
      sql`length(${table.scope}) <= 1200`,
    ),
    check(
      'knowledge_agent_configs_boundaries_check',
      sql`length(${table.boundaries}) <= 2000`,
    ),
    check(
      'knowledge_agent_configs_insufficient_evidence_check',
      sql`length(btrim(${table.insufficientEvidenceMessage})) between 1 and 1000`,
    ),
    check('knowledge_agent_configs_version_check', sql`${table.version} >= 1`),
  ],
);
export const knowledgeDrafts = pgTable(
  'knowledge_drafts',
  {
    baseId: uuid('base_id')
      .primaryKey()
      .references(() => knowledgeHosts.baseId),
    releaseId: uuid('release_id').notNull().unique(),
    parentId: uuid('parent_id'),
  },
  (t) =>
    [t.releaseId, t.parentId].map((col) =>
      foreignKey({
        columns: [col, t.baseId],
        foreignColumns: [
          knowledgeBaseReleases.id,
          knowledgeBaseReleases.knowledgeBaseId,
        ],
      }),
    ),
);
export const knowledgeActions = pgTable('knowledge_actions', {
  id: bigint('id', { mode: 'bigint' }).primaryKey().generatedAlwaysAsIdentity(),
  actor: text('actor').notNull(),
  tenant: text('tenant_id').notNull(),
  host: text('host_id').notNull(),
  action: text('action').notNull(),
  resource: text('resource'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
});
export const knowledgeUploads = pgTable(
  'knowledge_uploads',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: text('tenant_id').notNull(),
    hostId: text('host_id').notNull(),
    knowledgeBaseId: uuid('knowledge_base_id')
      .notNull()
      .references(() => knowledgeBases.id, { onDelete: 'restrict' }),
    releaseId: uuid('release_id').references(() => knowledgeBaseReleases.id, {
      onDelete: 'restrict',
    }),
    documentId: uuid('document_id').references(() => knowledgeDocuments.id, {
      onDelete: 'restrict',
    }),
    storageKey: text('storage_key').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    sha256: text('sha256').notNull(),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').notNull(),
    byteSize: integer('byte_size').notNull(),
    status: text('status')
      .$type<'received' | 'processing' | 'ready' | 'failed'>()
      .notNull()
      .default('received'),
    failureMessage: text('failure_message'),
    extractedPages: integer('extracted_pages'),
    chunkCount: integer('chunk_count'),
    metadata: jsonb('metadata'),
    attempts: integer('attempts').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'upload_owner',
      columns: [table.tenantId, table.hostId, table.knowledgeBaseId],
      foreignColumns: [
        knowledgeHosts.tenantId,
        knowledgeHosts.hostId,
        knowledgeHosts.baseId,
      ],
    }),
    foreignKey({
      name: 'upload_release',
      columns: [table.releaseId, table.knowledgeBaseId],
      foreignColumns: [
        knowledgeBaseReleases.id,
        knowledgeBaseReleases.knowledgeBaseId,
      ],
    }),
    index('upload_queue')
      .on(table.status, table.updatedAt)
      .where(sql`${table.status} in ('received','processing')`),
    uniqueIndex('knowledge_uploads_host_idempotency_uq').on(
      table.hostId,
      table.idempotencyKey,
    ),
    index('knowledge_uploads_host_hash_idx').on(table.hostId, table.sha256),
    index('knowledge_uploads_tenant_host_created_idx').on(
      table.tenantId,
      table.hostId,
      table.createdAt,
    ),
    check(
      'knowledge_uploads_status_check',
      sql`${table.status} in ('received', 'processing', 'ready', 'failed')`,
    ),
    check('knowledge_uploads_size_check', sql`${table.byteSize} >= 0`),
    check(
      'knowledge_uploads_hash_check',
      sql`${table.sha256} ~ '^[0-9a-f]{64}$'`,
    ),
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
export const knowledgeRequests = pgTable(
  'knowledge_requests',
  {
    baseId: uuid('base_id')
      .notNull()
      .references(() => knowledgeHosts.baseId),
    key: text('request_key').notNull(),
    fingerprint: text('fingerprint').notNull(),
    upload: uuid('upload_id')
      .notNull()
      .references(() => knowledgeUploads.id),
  },
  (t) => [primaryKey({ columns: [t.baseId, t.key] })],
);
