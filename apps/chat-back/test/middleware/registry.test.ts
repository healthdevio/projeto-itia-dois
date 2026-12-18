import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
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
  const row = {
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
  const token = issue();
  const identity = verify(token);
  assert.equal(identity?.knowledgeHostId, 'host_a');
  assert.equal(verify(issue({ session: 'next' }))?.userId, identity?.userId);
  assert.notEqual(
    verify(issue({ subject: 'another' }))?.userId,
    identity?.userId,
  );
  const second = verify(issue({ tenant: 'b' }, env.OMNIA_SECRET_ALT));
  assert.equal(second?.knowledgeHostId, 'host_b');
  assert.notEqual(second?.userId, identity?.userId);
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
  writeFileSync(file, JSON.stringify([row]));
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 61000);
  assert.equal(verify(token), undefined);
  writeFileSync(file, '[]');
  assert.equal(verify(issue()), undefined);
});

test('registry resolves any host credential from the mounted secret bundle', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'registry-secrets-'));
  const registryFile = join(dir, 'registry.json');
  const credentialsFile = join(dir, 'credentials.json');
  t.after(() => {
    unlinkSync(registryFile);
    unlinkSync(credentialsFile);
    rmdirSync(dir);
  });
  const secret = () => randomBytes(32).toString('hex');
  const apiKey = secret();
  const signingKey = secret();
  const env = {
    HOST_ADAPTER: 'registry',
    KNOWLEDGE_HOST_DEPLOYMENT_MODE: 'shared',
    OMNIA_REGISTRY_FILE: registryFile,
    OMNIA_REGISTRY_CREDENTIALS_FILE: credentialsFile,
    // A configured bundle takes precedence over any legacy environment values.
    OMNIA_SECRET_POMBO_API: secret(),
    OMNIA_SECRET_POMBO_SIGN: secret(),
  };
  const origin = 'https://pombo.test';
  const row = {
    id: 'pombo-default',
    name: 'Pombo',
    active: true,
    system: 'pombo',
    tenant: 'default',
    knowledge: 'host_pombo',
    origins: [origin],
    baseUrl: origin,
    apiKey: 'OMNIA_SECRET_POMBO_API',
    keys: [{ kid: 'v1', secret: 'OMNIA_SECRET_POMBO_SIGN' }],
    tools: [],
    maxTools: 1,
    version: '1.0.0',
  };
  writeFileSync(registryFile, JSON.stringify([row]));
  writeFileSync(
    credentialsFile,
    JSON.stringify({
      OMNIA_SECRET_POMBO_API: apiKey,
      OMNIA_SECRET_POMBO_SIGN: signingKey,
    }),
  );
  const token = issueEmbedToken(
    {
      system: 'pombo',
      tenant: 'default',
      subject: 'pombo-user',
      session: 'pombo-session',
      origin,
      kid: 'v1',
    },
    signingKey,
  );
  assert.equal(verifyEmbedToken(token, env)?.knowledgeHostId, 'host_pombo');

  writeFileSync(
    credentialsFile,
    JSON.stringify({ OMNIA_SECRET_POMBO_API: apiKey }),
  );
  assert.equal(verifyEmbedToken(token, env), undefined);
});
