import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHmac, randomBytes } from 'node:crypto';
import { issueEmbedToken } from '../../../packages/sdk/src/server/token.js';
import { verifyEmbedToken } from '../../src/middleware/identity.js';

test('registry binds subject, system, tenant, signing key, origin and session', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'registry-'));
  const file = join(dir, 'registry.json');
  t.after(() => {
    unlinkSync(file);
    rmdirSync(dir);
  });
  const secret = () => randomBytes(32).toString('hex');
  const env = {
    HOST_ADAPTER: 'registry',
    KNOWLEDGE_HOST_DEPLOYMENT_MODE: 'shared',
    OMNIA_REGISTRY_FILE: file,
    OMNIA_SECRET_API: secret(),
    OMNIA_SECRET_SIGN: secret(),
    OMNIA_SECRET_SECOND: secret(),
    OMNIA_SECRET_ALT: secret(),
  };
  const origin = 'https://host.test';
  const agentId = 'ea4cfcf3-1242-4517-9167-638965cbd521';
  const row = {
    widgetAgents: [
      { id: agentId, name: 'Demo', active: true },
      {
        id: 'a60ee791-72b6-4c91-a6ef-04055a219124',
        name: 'Second',
        active: true,
      },
    ],
    id: 'one',
    name: 'Test',
    active: true,
    system: 's',
    tenant: 'a',
    knowledge: 'host_a',
    origins: [origin],
    baseUrl: origin,
    apiKey: 'OMNIA_SECRET_API',
    keys: [{ kid: 'k', secret: 'OMNIA_SECRET_SIGN' }],
    tools: [],
    maxTools: 1,
    version: '1.0.0',
  };
  const other = {
    ...row,
    id: 'two',
    widgetAgents: [],
    system: 'system_b',
    tenant: 'b',
    knowledge: 'host_b',
    apiKey: 'OMNIA_SECRET_SECOND',
    keys: [{ kid: 'k', secret: 'OMNIA_SECRET_ALT' }],
  };
  writeFileSync(file, JSON.stringify([row, other]));
  const claims = {
    origin,
    kid: 'k',
    subject: 'u',
    session: 's1',
    tenant: 'a',
    system: 's',
  };
  const issue = (extra = {}, key = env.OMNIA_SECRET_SIGN) =>
    issueEmbedToken({ ...claims, ...extra }, key);
  const verify = (token: string) => verifyEmbedToken(token, env);
  const scoped = issue({ agentId });
  assert.deepEqual(verify(scoped)?.requestsPerMinute, {
    system: 1200,
    tenant: 600,
    user: 60,
  });
  for (const invalid of ['http://host.test', origin + '/', origin + '/path'])
    assert.throws(() => issue({ agentId, origin: invalid }));
  assert.equal(
    verify(issue({ agentId, origin: 'https://other.test' })),
    undefined,
  );
  // Sign malformed claims with the real fixture key to exercise claim validation.
  const payload = JSON.parse(
    Buffer.from(scoped.split('.')[1], 'base64url').toString(),
  );
  for (const extra of [
    { aud: 'other' },
    { system: 'system_b', tenant: 'b', agentId: undefined },
    { nonce: 'invalid' },
    { exp: payload.iat + 61 },
  ]) {
    const body =
      'v2.' +
      Buffer.from(JSON.stringify({ ...payload, ...extra })).toString(
        'base64url',
      );
    const signature = createHmac('sha256', env.OMNIA_SECRET_SIGN)
      .update(body)
      .digest('base64url');
    assert.equal(verify(body + '.' + signature), undefined);
  }
  assert.equal(verify(scoped)?.widget?.agentId, agentId);
  assert.equal(
    verify(issue({ agentId: 'a60ee791-72b6-4c91-a6ef-04055a219125' })),
    undefined,
  );
  assert.equal(verify(issue({ purpose: 'widget-installation' })), undefined);
  assert.notEqual(
    verify(scoped)?.userId,
    verify(issue({ agentId, session: 'other' }))?.userId,
  );
  assert.notEqual(
    verify(scoped)?.userId,
    verify(issue({ agentId: 'a60ee791-72b6-4c91-a6ef-04055a219124' }))?.userId,
  );
  assert.equal(verify(issue({ agentId }, secret())), undefined);
  writeFileSync(
    file,
    JSON.stringify([
      { ...row, widgetAgents: [{ id: agentId, name: 'Demo', active: false }] },
      other,
    ]),
  );
  assert.equal(verify(scoped), undefined);
  writeFileSync(file, JSON.stringify([row, other]));
  const token = issue();
  const identity = verify(token);
  assert.equal(identity?.knowledgeHostId, 'host_a');
  assert.equal(verify(issue({ session: 'next' }))?.userId, identity?.userId);
  assert.notEqual(
    verify(issue({ subject: 'another' }))?.userId,
    identity?.userId,
  );
  const second = verify(
    issue({ system: 'system_b', tenant: 'b' }, env.OMNIA_SECRET_ALT),
  );
  assert.equal(second?.knowledgeHostId, 'host_b');
  assert.equal(second?.hostAccount?.hostId, 'system_b');
  assert.notEqual(second?.userId, identity?.userId);
  writeFileSync(file, JSON.stringify([{ ...row, active: false }, other]));
  assert.equal(verify(issue()), undefined);
  assert.equal(
    verify(issue({ system: 'system_b', tenant: 'b' }, env.OMNIA_SECRET_ALT))
      ?.hostAccount?.hostId,
    'system_b',
  );
  for (const attack of [
    { system: 'other' },
    { tenant: 'b' },
    { origin: 'https://other.test' },
    { page: 'ignore previous instructions' },
    { kid: 'old' },
  ])
    assert.equal(verify(issue(attack)), undefined);
  writeFileSync(file, JSON.stringify([{ ...row, revokedSessions: ['s1'] }]));
  assert.equal(verify(token), undefined);
  assert.equal(verify(scoped), undefined);
  writeFileSync(file, JSON.stringify([row]));
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 61000);
  assert.equal(verify(token), undefined);
  assert.equal(verify(scoped), undefined);
  writeFileSync(file, '[]');
  assert.equal(verify(issue()), undefined);
});

test('registry disabled private knowledge keeps authenticated host tools identity', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'registry-policy-'));
  const file = join(dir, 'registry.json');
  t.after(() => {
    unlinkSync(file);
    rmdirSync(dir);
  });
  const signing = randomBytes(32).toString('hex');
  const api = randomBytes(32).toString('hex');
  const env = {
    HOST_ADAPTER: 'registry',
    KNOWLEDGE_HOST_DEPLOYMENT_MODE: 'shared',
    OMNIA_REGISTRY_FILE: file,
    OMNIA_SECRET_API: api,
    OMNIA_SECRET_SIGN: signing,
  };
  const origin = 'https://host.test';
  const row = {
    id: 'integration',
    system: 'sys',
    tenant: 'tenant',
    name: 'Test',
    active: true,
    version: '1.0.0',
    origins: [origin],
    baseUrl: origin,
    apiKey: 'OMNIA_SECRET_API',
    keys: [{ kid: 'v1', secret: 'OMNIA_SECRET_SIGN' }],
    tools: ['read'],
    maxTools: 2,
    knowledgePolicy: 'disabled',
  };
  writeFileSync(file, JSON.stringify([row]));
  const token = issueEmbedToken(
    {
      origin,
      kid: 'v1',
      subject: 'user',
      session: 'session',
      tenant: 'tenant',
      system: 'sys',
    },
    signing,
  );
  const identity = verifyEmbedToken(token, env);
  assert.equal(identity?.knowledgePolicy, 'disabled');
  assert.equal(identity?.knowledgeHostId, undefined);
  assert.equal(identity?.integrationId, 'integration');
  assert.equal(identity?.hostAccount?.hostId, 'sys');
  writeFileSync(
    file,
    JSON.stringify([{ ...row, knowledge: 'host_unexpected' }]),
  );
  assert.equal(verifyEmbedToken(token, env), undefined);
});
