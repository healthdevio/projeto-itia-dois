import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import request from 'supertest';
import {
  createSessionCookieValue,
  SESSION_COOKIE_NAME,
} from '../../src/middleware/identity.js';
import { createTestApp } from '../helpers/nest-app.js';

test('registry mantém o chat standalone e rejeita um token integrado inválido', async (t) => {
  const previous = process.env;
  process.env = {
    ...previous,
    HOST_CONTEXT_ENABLED: '1',
    HOST_ADAPTER: 'registry',
    KNOWLEDGE_HOST_DEPLOYMENT_MODE: 'shared',
    OMNIA_REGISTRY_FILE: 'unused-test-registry.json',
    SESSION_SECRET: randomUUID(),
  };
  t.after(() => {
    process.env = previous;
  });
  const app = await createTestApp();
  t.after(async () => {
    await app.close();
  });
  const api = request(app.getHttpServer());
  const cookie =
    SESSION_COOKIE_NAME + '=' + createSessionCookieValue(randomUUID());
  await api.get('/health/live?probe=1').expect(200);
  await api.post('/health/live').expect(404);
  await api.get('/health/live/extra').expect(404);
  const noCookie = await api.get('/api/conversations/current').expect(500);
  assert.match(String(noCookie.headers['set-cookie']), /omnia_sid=/);
  await api.get('/api/conversations/current').set('Cookie', cookie).expect(500);
  await api
    .get('/api/conversations/current')
    .set('Cookie', cookie)
    .set('X-Omnia-Tenant-Token', 'invalid')
    .expect(401);
});
