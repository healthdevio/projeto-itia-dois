import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { RequestIdentity } from '../../middleware/identity.js';
import {
  HostIntegrationError,
  type HostIntegration,
  type HostPrincipal,
} from '../../models/host-integration.js';
import {
  createHttpHostIntegration,
  loadHostHttpConfig,
} from './host-http-adapter.js';
import { parseHostConversationContext } from './host-context.parser.js';
import { loadHostContextLimits } from './host-context.config.js';

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const ref = z.string().regex(/^OMNIA_SECRET_[A-Z0-9_]+$/);
const credentialBundleSchema = z.record(
  ref,
  z
    .string()
    .min(32)
    .max(4096)
    .refine((value) => value === value.trim()),
);
const entry = z
  .object({
    id,
    system: id,
    tenant: id,
    name: z.string().min(1),
    description: z.string().optional(),
    active: z.boolean(),
    version: z.literal('1.0.0'),
    origins: z.array(z.string().url()).min(1),
    knowledge: z
      .string()
      .regex(/^host_[a-zA-Z0-9][a-zA-Z0-9_-]*$/)
      .optional(),
    knowledgePolicy: z
      .enum(['required', 'optional', 'disabled'])
      .default('required'),
    allowInternalNetwork: z.boolean().default(false),
    baseUrl: z.string().url(),
    executionBaseUrl: z.string().url().optional(),
    apiKey: ref,
    keys: z.array(z.object({ kid: id, secret: ref }).strict()).min(1),
    tools: z.array(z.string().min(1)),
    requestsPerMinute: z
      .object({
        system: z.number().int().positive(),
        tenant: z.number().int().positive(),
        user: z.number().int().positive(),
      })
      .strict()
      .default({ system: 1200, tenant: 600, user: 60 }),
    maxTools: z.number().int().positive().max(100),
    widgetAgents: z
      .array(
        z
          .object({
            id: z.uuid(),
            name: z.string().trim().min(1).max(80),
            active: z.boolean(),
            origins: z.array(z.string().url()).min(1).optional(),
          })
          .strict(),
      )
      .default([]),
    revokedSessions: z.array(id).default([]),
    theme: z.enum(['light', 'dark']).optional(),
    createdAt: z.iso.datetime().optional(),
    updatedAt: z.iso.datetime().optional(),
  })
  .strict();
const registryEntry = entry.superRefine((row, ctx) => {
  if (row.knowledgePolicy === 'disabled' && row.knowledge !== undefined)
    ctx.addIssue({
      code: 'custom',
      message: 'disabled policy cannot declare knowledge',
    });
  if (row.knowledgePolicy !== 'disabled' && !row.knowledge)
    ctx.addIssue({
      code: 'custom',
      message: 'required/optional policy must declare knowledge',
    });
});
const claims = z
  .object({
    system: id,
    tenant: id,
    subject: id,
    session: id,
    kid: id,
    origin: z.string().url(),
    aud: z.literal('omnia'),
    iat: z.number().int(),
    exp: z.number().int(),
    nonce: z.uuid(),
    page: id.optional(),
    agentId: z.uuid().optional(),
    purpose: z.literal('widget-installation').optional(),
  })
  .strict();

function denied(): never {
  throw new HostIntegrationError('forbidden', 'Integration unavailable');
}
function loadCredentialBundle(env: NodeJS.ProcessEnv) {
  const path = env.OMNIA_REGISTRY_CREDENTIALS_FILE?.trim();
  if (!path) return undefined;
  return credentialBundleSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}
function lookup(env: NodeJS.ProcessEnv, system?: string, tenant?: string) {
  if (
    env.HOST_ADAPTER !== 'registry' ||
    env.KNOWLEDGE_HOST_DEPLOYMENT_MODE !== 'shared' ||
    !env.OMNIA_REGISTRY_FILE
  )
    return denied();
  const entries = z
    .array(registryEntry)
    .parse(JSON.parse(readFileSync(env.OMNIA_REGISTRY_FILE, 'utf8')));
  const credentials = loadCredentialBundle(env);
  const used = new Set<string>();
  const agentIds = new Set<string>();
  for (const item of entries) {
    for (const agent of item.widgetAgents) {
      if (
        agentIds.has(agent.id) ||
        agent.origins?.some(
          (origin) => !item.origins.includes(origin) || !isWidgetOrigin(origin),
        )
      )
        return denied();
      agentIds.add(agent.id);
    }
    if (!item.active) continue;
    if (
      item.system === system &&
      item.requestsPerMinute?.system !==
        entries.find((e) => e.active && e.system === system)?.requestsPerMinute
          ?.system
    )
      return denied();
    if (new Set(item.keys.map((k) => k.kid)).size !== item.keys.length)
      return denied();
    for (const key of [item.apiKey, ...item.keys.map((k) => k.secret)]) {
      const value = credential(env, key, credentials);
      if (used.has(value)) return denied();
      used.add(value);
    }
  }
  const matches = entries.filter(
    (e) => e.system === system && e.tenant === tenant,
  );
  const row = matches[0];
  if (
    matches.length !== 1 ||
    !row.active ||
    entries.some(
      (e) =>
        e !== row &&
        (e.id === row.id || (row.knowledge && e.knowledge === row.knowledge)),
    )
  )
    return denied();
  return row;
}
function credential(
  env: NodeJS.ProcessEnv,
  key?: string,
  credentials = loadCredentialBundle(env),
) {
  const value = key && (credentials ? credentials[key] : env[key]);
  if (!value || value !== value.trim() || value.length < 32) return denied();
  return value;
}
export function verifyRegistryToken(
  token: string,
  env: NodeJS.ProcessEnv,
): RequestIdentity | undefined {
  try {
    const match = /^v2\.([A-Za-z0-9_-]{1,2048})\.([A-Za-z0-9_-]{43})$/.exec(
      token,
    );
    if (!match) return;
    const c = claims.parse(
      JSON.parse(Buffer.from(match[1], 'base64url').toString()),
    );
    const row = lookup(env, c.system, c.tenant);
    const agent = row.widgetAgents.find((a) => a.id === c.agentId);
    const installation = c.purpose === 'widget-installation';
    const now = Math.floor(Date.now() / 1000);
    if (
      (installation && !c.agentId) ||
      (c.agentId && (!agent || (!installation && !agent.active))) ||
      c.exp <= now ||
      c.iat > now ||
      c.exp - c.iat > 60 ||
      row.revokedSessions.includes(c.session)
    )
      return;
    const secret = credential(
      env,
      row.keys.find((k) => k.kid === c.kid)?.secret,
    );
    const mac = createHmac('sha256', secret)
      .update('v2.' + match[1])
      .digest('base64url');
    if (!timingSafeEqual(Buffer.from(mac), Buffer.from(match[2]))) return;
    if (
      ((agent || env.NODE_ENV === 'production') && !isWidgetOrigin(c.origin)) ||
      !row.origins.includes(c.origin) ||
      (agent?.origins && !agent.origins.includes(c.origin))
    ) {
      console.warn('widget.origin_denied');
      return;
    }
    return {
      userId:
        'registry:' +
        createHash('sha256')
          .update(
            JSON.stringify([
              row.id,
              c.system,
              c.tenant,
              c.subject,
              ...(c.agentId ? [c.agentId, c.session] : []),
            ]),
          )
          .digest('base64url'),
      tenantId: c.tenant,
      ...(row.knowledge ? { knowledgeHostId: row.knowledge } : {}),
      knowledgePolicy: row.knowledgePolicy,
      hostAccount: {
        hostId: c.system,
        subject: c.subject,
        sessionId: c.session,
      },
      ...(agent
        ? {
            widget: {
              agentId: agent.id,
              origin: c.origin,
              installation,
              name: agent.name,
              active: agent.active,
              hostName: row.name,
            },
          }
        : {}),
      integrationId: row.id,
      requestsPerMinute: row.requestsPerMinute,
      page: c.page,
    };
  } catch {
    return;
  }
}

export function registryIntegration(env: NodeJS.ProcessEnv): HostIntegration {
  function resolve(p: HostPrincipal, write = false) {
    const row = lookup(env, p.host_id, p.tenant_id);
    if (
      !p.session_id ||
      p.integration_id !== row.id ||
      row.revokedSessions.includes(p.session_id)
    )
      return denied();
    const internalHosts = [
      ...(env.HOST_HTTP_ALLOWED_INTERNAL_HOSTS ?? '')
        .split(',')
        .filter(Boolean),
      ...(row.allowInternalNetwork
        ? [
            new URL(row.baseUrl).hostname,
            ...(row.executionBaseUrl
              ? [new URL(row.executionBaseUrl).hostname]
              : []),
          ]
        : []),
    ];
    const config = loadHostHttpConfig({
      ...env,
      HOST_HTTP_ALLOW_INSECURE: '0',
      HOST_HTTP_ALLOWED_INTERNAL_HOSTS: internalHosts.join(','),
      HOST_HTTP_BASE_URL: write
        ? (row.executionBaseUrl ?? row.baseUrl)
        : row.baseUrl,
      HOST_HTTP_API_KEY: credential(env, row.apiKey),
    });
    return { row, adapter: createHttpHostIntegration(config) };
  }
  return {
    async loadConversationContext(request) {
      const { row, adapter } = resolve(request.principal);
      const context = parseHostConversationContext(
        await adapter.loadConversationContext(request),
        loadHostContextLimits(env),
      );
      context.tools = context.tools
        .filter(
          (tool) =>
            row.tools.includes(tool.name) &&
            tool.required_permissions.every((p) =>
              context.chat_context.permissions?.includes(p),
            ),
        )
        .slice(0, row.maxTools);
      return context;
    },
    async executeTool(request) {
      const { row, adapter } = resolve(request.principal, true);
      if (!row.tools.includes(request.tool_call.tool_name)) return denied();
      return adapter.executeTool(request);
    },
  };
}
function isWidgetOrigin(value: string) {
  try {
    const url = new URL(value);
    return url.origin === value && url.protocol === 'https:';
  } catch {
    return false;
  }
}
