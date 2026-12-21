import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  getVerifiedRequestIdentity,
  attachVerifiedRequestIdentity,
} from '../../../src/middleware/identity.js';
import { resolverKnowledgeHostId } from '../../../src/services/message-processing/message-processing.service.js';
import { shouldIncludePrivatePublication } from '../../../../packages/knowledge/rag/publication-resolver.js';

void describe('autorização de hospedeiro do Knowledge', () => {
  void it('aplica required/optional/disabled sem fallback entre Hosts', () => {
    assert.throws(() =>
      shouldIncludePrivatePublication('required', 'host_a', 0),
    );
    assert.equal(
      shouldIncludePrivatePublication('optional', 'host_a', 0),
      false,
    );
    assert.equal(
      shouldIncludePrivatePublication('optional', 'host_a', 1),
      true,
    );
    assert.throws(() =>
      shouldIncludePrivatePublication('optional', 'host_a', 2),
    );
    assert.equal(
      shouldIncludePrivatePublication('disabled', undefined, 0),
      false,
    );
    assert.throws(() =>
      shouldIncludePrivatePublication('required', undefined, 1),
    );
  });
  void it('autoriza somente host_id presente na identidade confiável no modo compartilhado', () => {
    const env = { KNOWLEDGE_HOST_DEPLOYMENT_MODE: 'shared' };
    assert.equal(
      resolverKnowledgeHostId(
        { userId: 'user-1', knowledgeHostId: 'host_01' },
        env,
      ),
      'host_01',
    );
    assert.equal(
      resolverKnowledgeHostId(
        { userId: 'user-2', knowledgeHostId: 'host_02' },
        env,
      ),
      'host_02',
    );
    assert.equal(resolverKnowledgeHostId({ userId: 'user-3' }, env), undefined);
  });

  void it('nega anônimo, identidade sem autorização e configuração legada', () => {
    assert.equal(
      resolverKnowledgeHostId(
        { userId: 'anonymous', knowledgeHostId: 'host_01' },
        { KNOWLEDGE_HOST_DEPLOYMENT_MODE: 'shared' },
      ),
      undefined,
    );
    assert.equal(
      resolverKnowledgeHostId(
        { userId: 'user-1', knowledgeHostId: 'host_01' },
        {},
      ),
      undefined,
    );
    assert.equal(
      resolverKnowledgeHostId(
        { userId: 'user-1' },
        { KNOWLEDGE_HOST_ACCESS_ENABLED: '1', KNOWLEDGE_HOST_ID: 'host_01' },
      ),
      undefined,
    );
  });

  void it('permite deployment exclusivo apenas com ID, deployment e restrição de ingress explícitos', () => {
    const identity = {
      userId: 'gateway-user',
      hostAccount: {
        hostId: 'host_01',
        subject: 'verified-user',
        sessionId: 'verified-session',
      },
    };
    const valid = {
      KNOWLEDGE_HOST_DEPLOYMENT_MODE: 'exclusive',
      KNOWLEDGE_HOST_ID: 'host_01',
      KNOWLEDGE_HOST_DEPLOYMENT_ID: 'omnia-host-01-prod',
      KNOWLEDGE_HOST_INGRESS_RESTRICTED: '1',
    };
    assert.equal(resolverKnowledgeHostId(identity, valid), 'host_01');
    assert.equal(
      resolverKnowledgeHostId({ userId: 'standalone-user' }, valid),
      undefined,
    );
    assert.equal(
      resolverKnowledgeHostId(
        {
          ...identity,
          hostAccount: { ...identity.hostAccount, hostId: 'host_02' },
        },
        valid,
      ),
      undefined,
    );
    assert.equal(
      resolverKnowledgeHostId(identity, {
        ...valid,
        KNOWLEDGE_HOST_INGRESS_RESTRICTED: '0',
      }),
      undefined,
    );
    assert.equal(
      resolverKnowledgeHostId(identity, {
        ...valid,
        KNOWLEDGE_HOST_DEPLOYMENT_ID: '',
      }),
      undefined,
    );
    assert.equal(
      resolverKnowledgeHostId(identity, {
        ...valid,
        KNOWLEDGE_HOST_ID: 'not-a-host',
      }),
      undefined,
    );
    assert.equal(
      resolverKnowledgeHostId({ userId: 'anonymous' }, valid),
      undefined,
    );
  });

  void it('não lê host_id de body ou headers; somente do slot privado do backend', () => {
    const forgedRequest = {
      body: { host_id: 'host_02' },
      headers: { 'x-host-id': 'host_02' },
    };
    assert.equal(
      getVerifiedRequestIdentity(
        forgedRequest as unknown as import('../../../src/middleware/identity.js').RequestWithVerifiedIdentity,
      ),
      undefined,
    );
    attachVerifiedRequestIdentity(
      forgedRequest as unknown as import('../../../src/middleware/identity.js').RequestWithVerifiedIdentity,
      { userId: 'trusted-user', knowledgeHostId: 'host_01' },
    );
    assert.deepEqual(
      getVerifiedRequestIdentity(
        forgedRequest as unknown as import('../../../src/middleware/identity.js').RequestWithVerifiedIdentity,
      ),
      {
        userId: 'trusted-user',
        knowledgeHostId: 'host_01',
      },
    );
    assert.equal(
      resolverKnowledgeHostId(
        getVerifiedRequestIdentity(
          forgedRequest as unknown as import('../../../src/middleware/identity.js').RequestWithVerifiedIdentity,
        )!,
        { KNOWLEDGE_HOST_DEPLOYMENT_MODE: 'shared' },
      ),
      'host_01',
    );
  });
});
