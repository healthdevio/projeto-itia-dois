import { verifyRegistryToken } from '../services/host/registry.js';
import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  Injectable,
  UnauthorizedException,
  HttpException,
  type NestMiddleware,
} from '@nestjs/common';

export type RequestIdentity = {
  userId: string;
  tenantId?: string;
  integrationId?: string;
  widget?: {
    agentId: string;
    origin: string;
    installation: boolean;
    name: string;
    active: boolean;
    hostName: string;
  };
  requestsPerMinute?: { system: number; tenant: number; user: number };
  page?: string;
  hostAccount?: Readonly<{
    hostId: string;
    subject: string;
    sessionId: string;
  }>;

  /** Host claim populated only by trusted authentication/authorization middleware. */
  knowledgeHostId?: string;
  /** Private Knowledge policy populated by a verified Registry entry. */
  knowledgePolicy?: 'required' | 'optional' | 'disabled';
};

/** Server-side request slot. It cannot be populated from JSON, query, or headers. */
export const VERIFIED_REQUEST_IDENTITY = Symbol(
  'omnia.verified-request-identity',
);

export interface RequestWithVerifiedIdentity {
  [VERIFIED_REQUEST_IDENTITY]?: RequestIdentity;
}

export function attachVerifiedRequestIdentity(
  request: RequestWithVerifiedIdentity,
  identity: RequestIdentity,
): void {
  request[VERIFIED_REQUEST_IDENTITY] = identity;
}

export function getVerifiedRequestIdentity(
  request: RequestWithVerifiedIdentity,
): RequestIdentity | undefined {
  const identity = request[VERIFIED_REQUEST_IDENTITY];
  if (
    !identity ||
    typeof identity.userId !== 'string' ||
    !identity.userId.trim()
  ) {
    return undefined;
  }
  return identity;
}

export const ANONYMOUS_IDENTITY: RequestIdentity = {
  userId: 'anonymous',
};

export function hasAuthenticatedHostIdentity(
  identity: RequestIdentity | undefined,
): identity is RequestIdentity {
  return Boolean(
    identity &&
    (identity.integrationId ||
      identity.hostAccount ||
      identity.knowledgeHostId),
  );
}

export const SESSION_COOKIE_NAME = 'omnia_sid';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 dias
const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const EPHEMERAL_DEV_SECRET = randomBytes(32);

function resolveSessionSecret(
  env: NodeJS.ProcessEnv = process.env,
): Buffer | string {
  const configured = env.SESSION_SECRET?.trim();
  if (configured) {
    if (env.NODE_ENV === 'production' && configured.length < 32) {
      throw new Error(
        'SESSION_SECRET deve ter pelo menos 32 caracteres em produção.',
      );
    }
    return configured;
  }

  if (env.NODE_ENV === 'production') {
    throw new Error(
      'SESSION_SECRET é obrigatória em produção para assinar sessões de usuário.',
    );
  }

  return EPHEMERAL_DEV_SECRET;
}

function signUserId(userId: string, secret: Buffer | string): string {
  return createHmac('sha256', secret).update(userId).digest('base64url');
}

export function createSessionCookieValue(
  userId: string,
  secret: Buffer | string = resolveSessionSecret(),
): string {
  return `${userId}.${signUserId(userId, secret)}`;
}

export function verifySessionCookieValue(
  rawValue: string | undefined,
  secret: Buffer | string = resolveSessionSecret(),
): string | null {
  if (!rawValue) return null;
  const dotIndex = rawValue.indexOf('.');
  if (dotIndex <= 0) return null;

  const userId = rawValue.slice(0, dotIndex);
  const signature = rawValue.slice(dotIndex + 1);
  if (!UUID_V4_PATTERN.test(userId) || !signature) return null;

  const expected = signUserId(userId, secret);
  const actualBuf = Buffer.from(signature);
  const expectedBuf = Buffer.from(expected);

  if (actualBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(actualBuf, expectedBuf)) return null;

  return userId;
}

function readCookieValue(
  cookieHeader: string | undefined,
  cookieName: string,
): string | undefined {
  if (!cookieHeader) return undefined;

  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    if (key === cookieName) {
      return part.slice(eqIndex + 1).trim();
    }
  }

  return undefined;
}

function appendSetCookie(res: ServerResponse, cookie: string): void {
  const existing = res.getHeader('Set-Cookie');
  if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing.map(String), cookie]);
    return;
  }
  if (existing) {
    res.setHeader('Set-Cookie', [String(existing), cookie]);
    return;
  }
  res.setHeader('Set-Cookie', cookie);
}

export function verifyEmbedToken(
  token: string | string[] | undefined,
  env: NodeJS.ProcessEnv = process.env,
): RequestIdentity | undefined {
  if (
    env.KNOWLEDGE_HOST_DEPLOYMENT_MODE !== 'shared' ||
    typeof token !== 'string'
  )
    return;
  if (env.HOST_ADAPTER === 'registry') return verifyRegistryToken(token, env);
  const match =
    /^([a-zA-Z0-9_-]{1,64})\.([a-zA-Z0-9_-]{1,128})\.(\d{10})\.([a-zA-Z0-9_-]{43})$/.exec(
      token,
    );
  if (!match) return;
  const [, tenantId, subject, expires, signature] = match;
  if (Number(expires) <= Date.now() / 1000) return;

  // Each host can issue credentials only for its own tenant.
  let config;
  try {
    config = JSON.parse(env.OMNIA_EMBED_TENANTS ?? '{}')?.[tenantId];
  } catch {
    return;
  }
  const secret = config?.secret;
  const knowledgeHostId = config?.hostId;
  if (
    typeof secret !== 'string' ||
    secret.trim().length < 32 ||
    typeof knowledgeHostId !== 'string' ||
    !/^host_[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(knowledgeHostId)
  )
    return;
  const expected = createHmac('sha256', secret)
    .update(tenantId + '.' + subject + '.' + expires)
    .digest('base64url');
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return;
  return {
    userId:
      'embed:' +
      createHash('sha256')
        .update(JSON.stringify([knowledgeHostId, tenantId, subject]))
        .digest('base64url'),
    tenantId,
    knowledgeHostId,
  };
}

export function resolveRequestIdentity(
  req: IncomingMessage & RequestWithVerifiedIdentity,
  res: ServerResponse,
  secret: Buffer | string = resolveSessionSecret(),
): RequestIdentity {
  const token = req.headers['x-omnia-tenant-token'];
  // A missing token is the standalone path; a supplied invalid token still fails closed.
  const embed = verifyEmbedToken(token);
  if (embed) {
    attachVerifiedRequestIdentity(req, embed);
    return embed;
  }
  if (token !== undefined) {
    console.warn('widget.authentication_failed');
    throw new UnauthorizedException('Token do embed inválido ou expirado.');
  }

  const rawCookie = readCookieValue(req.headers.cookie, SESSION_COOKIE_NAME);
  const verifiedUserId = verifySessionCookieValue(rawCookie, secret);

  if (verifiedUserId) {
    const identity: RequestIdentity = { userId: verifiedUserId };
    attachVerifiedRequestIdentity(req, identity);
    return identity;
  }

  const newUserId = randomUUID();
  const signedValue = createSessionCookieValue(newUserId, secret);
  const isHttps =
    process.env.NODE_ENV === 'production' ||
    req.headers['x-forwarded-proto'] === 'https';

  const attributes = [
    `${SESSION_COOKIE_NAME}=${signedValue}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
    ...(isHttps ? ['Secure'] : []),
  ];

  appendSetCookie(res, attributes.join('; '));

  const identity: RequestIdentity = { userId: newUserId };
  attachVerifiedRequestIdentity(req, identity);
  return identity;
}

export function loadHostGateway(env: NodeJS.ProcessEnv = process.env) {
  const hostId = env.HOST_GATEWAY_ID?.trim();
  const key = env.HOST_GATEWAY_KEY?.trim();
  if (!hostId && !key) return undefined;
  if (env.HOST_ADAPTER === 'registry')
    throw new Error('Registry cannot use a static gateway');
  if (
    !hostId ||
    !/^host_[a-zA-Z0-9][a-zA-Z0-9_-]{0,100}$/.test(hostId) ||
    !key ||
    !/^[\x21-\x7e]{32,256}$/.test(key) ||
    key === env.HOST_HTTP_API_KEY?.trim() ||
    key === env.SESSION_SECRET?.trim()
  ) {
    throw new Error(
      'Configure HOST_GATEWAY_ID e uma HOST_GATEWAY_KEY exclusiva de 32 a 256 caracteres.',
    );
  }
  const expected = Buffer.from('Bearer ' + key);
  return (req: IncomingMessage): RequestIdentity => {
    const actual = Buffer.from(req.headers.authorization ?? '');
    const subject = req.headers['x-omnia-subject'];
    const sessionId = req.headers['x-omnia-session'];
    const tenantId = req.headers['x-omnia-tenant'];
    const valid = (id: unknown): id is string =>
      typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id);
    if (
      actual.length !== expected.length ||
      !timingSafeEqual(actual, expected) ||
      !valid(subject) ||
      !valid(sessionId) ||
      (tenantId !== undefined && !valid(tenantId))
    ) {
      throw new UnauthorizedException(
        'Identidade do Host ausente ou inválida.',
      );
    }
    const scope = JSON.stringify([
      hostId,
      tenantId ?? null,
      subject,
      sessionId,
    ]);
    return {
      userId: 'host:' + createHash('sha256').update(scope).digest('base64url'),
      hostAccount: { hostId, subject, sessionId },
      ...(tenantId ? { tenantId } : {}),
    };
  };
}

async function consumeEmbedCredential(
  identity: RequestIdentity,
  req: IncomingMessage,
  res: ServerResponse,
) {
  const digest = createHash('sha256')
    .update(String(req.headers['x-omnia-tenant-token']))
    .digest('hex');
  const { getPool } = await import('../db/client.js');
  const inserted = await getPool().query(
    "INSERT INTO embed_receipts (digest,expires_at) VALUES ($1,now()+interval '2 minutes') ON CONFLICT DO NOTHING",
    [digest],
  );
  if (!inserted.rowCount) {
    console.warn('widget.replay_denied');
    throw new UnauthorizedException('Embed token already used');
  }
  const cleanup =
    req.method === 'DELETE' &&
    /^\/api\/chat\/stream\/[^/?]+$/.test(
      (req as { originalUrl?: string }).originalUrl ?? req.url ?? '',
    );
  if (identity.requestsPerMinute && !cleanup) {
    const { system, tenant, user } = identity.requestsPerMinute;
    const systemId = identity.hostAccount!.hostId;
    // Fixed order for competing transactions. Count rejected attempts against broader limits too.
    const rows = await getPool().query<{ scope: string; requests: number }>(
      "INSERT INTO embed_usage (bucket,scope,requests) SELECT date_trunc('minute',now()),scope,1 FROM unnest($1::text[]) AS s(scope) ORDER BY scope ON CONFLICT(bucket,scope) DO UPDATE SET requests=embed_usage.requests+1 RETURNING scope,requests",
      [
        [
          'system:' + systemId,
          'tenant:' + systemId + ':' + identity.tenantId,
          'user:' + identity.userId,
        ],
      ],
    );
    const limits: Record<string, number> = { system, tenant, user };
    if (
      rows.rows.some((row) => row.requests > limits[row.scope.split(':')[0]])
    ) {
      console.warn('widget.rate_limited');
      res.setHeader('Retry-After', '60');
      throw new HttpException('Request limit reached', 429);
    }
  }
  if (digest.startsWith('0')) {
    await getPool().query(
      "DELETE FROM embed_usage WHERE bucket<now()-interval '2 minutes'",
    );
    await getPool().query(
      'DELETE FROM embed_receipts WHERE digest IN (SELECT digest FROM embed_receipts WHERE expires_at<now() LIMIT 500)',
    );
  }
}

@Injectable()
export class IdentityMiddleware implements NestMiddleware {
  private readonly gateway = loadHostGateway();
  private readonly secret = this.gateway ? undefined : resolveSessionSecret();

  async use(
    req: IncomingMessage & RequestWithVerifiedIdentity,
    res: ServerResponse,
    next: () => void,
  ): Promise<void> {
    const requested = req.headers['x-omnia-agent-id'];
    if (this.gateway && requested !== undefined)
      throw new UnauthorizedException('Widget requires Registry');
    if (this.gateway) {
      const path =
        (req as IncomingMessage & { originalUrl?: string }).originalUrl ??
        req.url;
      if (
        !/^\/health(?:\/(?:live|ready))?\/?$/.test(path?.split('?')[0] ?? '')
      ) {
        attachVerifiedRequestIdentity(req, this.gateway(req));
      }
    } else {
      const identity = resolveRequestIdentity(req, res, this.secret);
      if (requested !== undefined || identity.widget) {
        const w = identity.widget;
        if (
          !w ||
          requested !== w.agentId ||
          req.headers['x-omnia-parent-origin'] !== w.origin ||
          req.headers['x-omnia-system'] !== identity.hostAccount?.hostId
        ) {
          console.warn(
            w && req.headers['x-omnia-parent-origin'] !== w.origin
              ? 'widget.origin_denied'
              : 'widget.scope_denied',
          );
          throw new UnauthorizedException('Widget scope mismatch');
        }
        if (
          w.installation &&
          (req.method !== 'GET' ||
            ((req as { originalUrl?: string }).originalUrl ?? req.url) !==
              '/api/widget/installation')
        )
          throw new UnauthorizedException('Installation only');
      }
      if (identity.integrationId) {
        try {
          await consumeEmbedCredential(identity, req, res);
        } catch (error) {
          if (error instanceof HttpException) throw error;
          console.error('widget.storage_failed');
          throw new HttpException('Widget unavailable', 503);
        }
      }
    }
    next();
  }
}
