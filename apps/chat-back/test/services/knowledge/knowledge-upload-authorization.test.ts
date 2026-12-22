import assert from 'node:assert/strict';
import { it } from 'node:test';
import { authorize } from '../../../src/services/knowledge/knowledge-upload-authorization.js';
const i = {
  userId: 'registry:u',
  integrationId: 'a',
  tenantId: 'org',
  knowledgeHostId: 'host_a',
  hostAccount: { hostId: 'system', sessionId: 's', subject: 'u' },
};
const config = JSON.stringify([
  {
    integration: 'a',
    tenant: 'org',
    host: 'host_a',
    subject: 'u',
    role: 'viewer',
  },
]);
it('exige conta individual e vínculo exato', () => {
  for (const identity of [
    undefined,
    { userId: 'anonymous' },
    { ...i, hostAccount: { ...i.hostAccount, sessionId: '' } },
    ...[true, false].map((installation) => ({
      ...i,
      widget: {
        installation,
        agentId: 'agent',
        origin: 'https://host.test',
        active: true,
        name: 'A',
        hostName: 'H',
      },
    })),
    { ...i, tenantId: 'org2' },
    { ...i, knowledgeHostId: 'host_b' },
    { ...i, hostAccount: { ...i.hostAccount, subject: 'outro' } },
  ])
    assert.throws(() => authorize(identity, undefined, false, false, config));
  assert.equal(authorize(i, undefined, false, false, config).role, 'viewer');
  assert.throws(() => authorize(i, undefined, true, false, config));
  assert.throws(() =>
    authorize(i, undefined, true, true, config.replace('viewer', 'editor')),
  );
});
