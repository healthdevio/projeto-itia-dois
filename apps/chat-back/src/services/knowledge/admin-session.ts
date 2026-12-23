import {
  randomBytes,
  randomUUID,
  createHash,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';
import {
  ForbiddenException,
  HttpException,
  UnauthorizedException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z } from 'zod';
import { getPool } from '../../db/client.js';
import { transaction, type Scope } from './draft.js';

export const loginName = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9_.@-]{2,127}$/);
const credentials = z
  .object({ login: loginName, password: z.string().min(1).max(256) })
  .strict();
const provision = credentials.extend({
  tenant: z.string().regex(/^[A-Za-z0-9_-]{1,100}$/),
  role: z.enum(['admin', 'editor', 'viewer']),
  password: z.string().min(15).max(256),
});
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const dummy =
  randomBytes(16).toString('hex') + ':' + randomBytes(64).toString('hex');
function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(
      password,
      salt,
      64,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (err, key) => (err ? reject(err) : resolve(key)),
    );
  });
}
export async function provisionAccount(input: unknown, reset = false) {
  const { login, password, tenant, role } = provision.parse(input);
  const salt = randomBytes(16).toString('hex');
  const encoded = salt + ':' + (await derive(password, salt)).toString('hex');
  await transaction(async (c) => {
    if (!reset) {
      await c.query(
        'insert into admin_accounts(id,login,password_hash,tenant,role) values($1,$2,$3,$4,$5)',
        [randomUUID(), login, encoded, tenant, role],
      );
      return;
    }
    const result = await c.query<{ id: string }>(
      'update admin_accounts set password_hash=$1,role=$2,disabled=false where login=$3 and tenant=$4 returning id',
      [encoded, role, login, tenant],
    );
    if (!result.rows[0]) throw Error('Conta inexistente');
    await c.query('delete from admin_sessions where account_id=$1', [
      result.rows[0].id,
    ]);
    await c.query('delete from admin_login_attempts where bucket=$1', [
      hash(login),
    ]);
  });
}
export async function disableAccount(login: string) {
  await transaction(async (c) => {
    const result = await c.query<{ id: string }>(
      'update admin_accounts set disabled=true where login=$1 returning id',
      [loginName.parse(login)],
    );
    if (!result.rows[0]) throw Error('Conta inexistente');
    await c.query('delete from admin_sessions where account_id=$1', [
      result.rows[0].id,
    ]);
  });
}

export const cookieName = '__Host-omnia_admin';
export const sessionAge = 8 * 60 * 60;
type PanelRequest = {
  headers: Record<string, string | string[] | undefined> & { cookie?: string };
  method: string;
};
export function checkOrigin(req: PanelRequest) {
  const origin = process.env.ADMIN_PANEL_ORIGIN;
  if (
    !origin ||
    !(
      origin.startsWith('https://') ||
      (process.env.NODE_ENV !== 'production' &&
        /^http:\/\/127\.0\.0\.1:\d+$/.test(origin))
    )
  )
    throw new ServiceUnavailableException('Acesso direto não configurado.');
  const headers = req.headers;
  if (
    headers['x-omnia-admin'] !== '1' ||
    headers['x-omnia-tenant-token'] !== undefined ||
    (headers['sec-fetch-site'] &&
      headers['sec-fetch-site'] !== 'same-origin') ||
    ((headers.origin !== undefined || !['GET', 'HEAD'].includes(req.method)) &&
      headers.origin !== origin)
  )
    throw new ForbiddenException('Origem inválida.');
}
function sessionDigest(req: PanelRequest) {
  const token = req.headers.cookie
    ?.split(';')
    .map((v) => v.trim())
    .find((v) => v.startsWith(cookieName + '='))
    ?.slice(cookieName.length + 1);
  return token && /^[a-f0-9]{64}$/.test(token) ? hash(token) : null;
}
const invalid = () => new UnauthorizedException('Usuário ou senha inválidos.');
const limited = () =>
  new HttpException('Muitas tentativas. Aguarde e tente novamente.', 429);
let activeChecks = 0;
async function throttle(bucket: string, limit: number, seconds: number) {
  const r = await getPool().query<{ attempts: number }>(
    `insert into admin_login_attempts as a(bucket,attempts,expires_at)
    values($1,1,now()+$2::int*interval '1 second')
    on conflict(bucket) do update set attempts=case when a.expires_at<=now() then 1 else a.attempts+1 end,
    expires_at=case when a.expires_at<=now() then excluded.expires_at else a.expires_at end returning attempts`,
    [bucket, seconds],
  );
  if (r.rows[0].attempts > limit) throw limited();
}

export async function loginAdmin(req: PanelRequest, input: unknown) {
  checkOrigin(req);
  const parsed = credentials.safeParse(input);
  if (!parsed.success) throw invalid();
  const { login, password } = parsed.data;
  if (activeChecks >= 3) throw limited();
  activeChecks++;
  try {
    const pool = getPool();
    await throttle('global', 60, 60);
    await pool.query(
      'delete from admin_login_attempts where expires_at<=now()',
    );
    await throttle(hash(login), 8, 900);
    const { rows } = await pool.query<{
      id: string;
      password_hash: string;
      disabled: boolean;
    }>('select id,password_hash,disabled from admin_accounts where login=$1', [
      login,
    ]);
    const user = rows[0];
    const [salt, key] = (user?.password_hash ?? dummy).split(':');
    const matches = timingSafeEqual(
      await derive(password, salt),
      Buffer.from(key, 'hex'),
    );
    if (!matches || !user || user.disabled) throw invalid();
    const token = randomBytes(32).toString('hex');
    await transaction(async (c) => {
      const current = await c.query(
        'select id from admin_accounts where id=$1 and password_hash=$2 and not disabled for update',
        [user.id, user.password_hash],
      );
      if (!current.rowCount) throw invalid();
      await c.query(
        'delete from admin_sessions where digest=$1 or expires_at<=now()',
        [sessionDigest(req)],
      );
      await c.query(
        "insert into admin_sessions(digest,account_id,expires_at) values($1,$2,now()+$3::int*interval '1 second')",
        [hash(token), user.id, sessionAge],
      );
      await c.query('delete from admin_login_attempts where bucket=$1', [
        hash(login),
      ]);
    });
    return token;
  } finally {
    activeChecks--;
  }
}
export async function logoutAdmin(req: PanelRequest) {
  checkOrigin(req);
  await getPool().query('delete from admin_sessions where digest=$1', [
    sessionDigest(req),
  ]);
}
export async function directScope(req: PanelRequest): Promise<Scope> {
  checkOrigin(req);
  const digest = sessionDigest(req);
  if (!digest) throw new UnauthorizedException();
  const { rows } = await getPool().query<{
    id: string;
    tenant: string;
    role: Scope['role'];
  }>(
    `select a.id,a.tenant,a.role from admin_sessions s join admin_accounts a on a.id=s.account_id
    where s.digest=$1 and s.expires_at>now() and not a.disabled`,
    [digest],
  );
  const user = rows[0];
  if (!user) throw new UnauthorizedException();
  return {
    actor: 'admin:' + user.id,
    tenant: user.tenant,
    role: user.role,
    registryHost: null,
    host:
      typeof req.headers['x-knowledge-host'] === 'string'
        ? req.headers['x-knowledge-host']
        : '',
  };
}
