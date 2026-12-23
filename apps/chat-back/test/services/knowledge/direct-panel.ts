import request from 'supertest';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { getPool } from '../../../src/db/client.js';
import {
  provisionAccount,
  disableAccount,
  cookieName,
} from '../../../src/services/knowledge/admin-session.js';

export async function exerciseDirect(app: INestApplication) {
  const api = request(app.getHttpServer());
  const origin = 'https://panel.test';
  process.env.ADMIN_PANEL_ORIGIN = origin;
  const headers = { Origin: origin, 'X-Omnia-Admin': '1' };
  const alice = { login: 'alice-direct', password: randomUUID() };
  const beta = { login: 'beta-direct', password: randomUUID() };
  const viewer = { login: 'view-direct', password: randomUUID() };
  const admin = { ...alice, tenant: 'direct-a', role: 'admin' };
  await provisionAccount(admin);
  await provisionAccount({ ...beta, tenant: 'direct-b', role: 'admin' });
  await provisionAccount({ ...viewer, tenant: 'direct-a', role: 'viewer' });
  const root = '/api/knowledge/documents';
  const login = (user: typeof alice) =>
    api.post('/api/admin/login').set(headers).send(user);
  async function signIn(user: typeof alice) {
    const result = await login(user).expect(201);
    const cookies = result.headers['set-cookie'] as unknown as string[];
    const cookie = cookies.find((c) => c.startsWith(cookieName + '='))!;
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /Secure/);
    assert.match(cookie, /SameSite=Strict/);
    return { ...headers, Cookie: cookie.split(';')[0] };
  }
  await api
    .post('/api/admin/login')
    .set(headers)
    .set('Origin', 'https://other.test')
    .send(alice)
    .expect(403);
  await login({ ...alice, password: randomUUID() }).expect(401);
  const session = await signIn(alice);
  const account = await api
    .get(root + '/account')
    .set(session)
    .expect(200);
  assert.deepEqual(account.body.data.hosts, []);
  await api
    .post(root + '/hosts')
    .set(session)
    .set('Origin', 'https://other.test')
    .send({ name: 'Negado' })
    .expect(403);
  await api
    .post(root + '/hosts')
    .set('Cookie', session.Cookie)
    .send({ name: 'Negado' })
    .expect(401);
  const created = await api
    .post(root + '/hosts')
    .set(session)
    .send({ name: 'Sistema Piloto' })
    .expect(201);
  const host = created.body.data.id;
  const agent = await api
    .post(root + '/agents')
    .set(session)
    .set('X-Knowledge-Host', host)
    .send({ name: 'Agente Piloto' })
    .expect(201);
  const other = await signIn(beta);
  await api
    .get(root + '/agents/' + agent.body.data.id)
    .set(other)
    .set('X-Knowledge-Host', host)
    .expect(404);
  await api.get(root).set(other).set('X-Knowledge-Host', host).expect(404);
  const readOnly = await signIn(viewer);
  await api
    .post(root + '/agents')
    .set(readOnly)
    .set('X-Knowledge-Host', host)
    .send({ name: 'Negado' })
    .expect(403);
  await api
    .get(root + '/agents/' + agent.body.data.id)
    .set(readOnly)
    .set('X-Knowledge-Host', host)
    .expect(200);
  await api.post('/api/admin/logout').set(session).expect(201);
  await api
    .get(root + '/account')
    .set(session)
    .expect(401);
  const expired = await signIn(alice);
  await getPool().query(
    'update admin_sessions set expires_at=now() where account_id=(select id from admin_accounts where login=$1)',
    [alice.login],
  );
  await api
    .get(root + '/account')
    .set(expired)
    .expect(401);
  await disableAccount(beta.login);
  await api
    .get(root + '/account')
    .set(other)
    .expect(401);
  await login(beta).expect(401);
  await provisionAccount(
    { ...viewer, tenant: 'direct-a', role: 'editor', password: randomUUID() },
    true,
  );
  await api
    .get(root + '/account')
    .set(readOnly)
    .expect(401);
  await getPool().query(
    "insert into admin_login_attempts values(encode(sha256(convert_to($1,'UTF8')),'hex'),8,now()+interval '1 minute')",
    [viewer.login],
  );
  await login(viewer).expect(429);
  console.log(
    'Acesso direto: cookies, CSRF, perfis, tenants, logout, expiração, revogação e limite OK',
  );
  return alice;
}
