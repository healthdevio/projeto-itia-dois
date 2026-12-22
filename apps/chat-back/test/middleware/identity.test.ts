import assert from 'node:assert/strict';
import type { ServerResponse } from 'node:http';
import { describe, it } from 'node:test';
import { UnauthorizedException } from '@nestjs/common';

import {
  SESSION_COOKIE_NAME,
  createSessionCookieValue,
  resolveRequestIdentity,
} from '../../src/middleware/identity.js';

type SessionRequest = Parameters<typeof resolveRequestIdentity>[0];

function createMockRes() {
  const headers = new Map<string, string | string[]>();
  return {
    getHeader(name: string) {
      return headers.get(name);
    },
    setHeader(name: string, value: string | string[]) {
      headers.set(name, value);
    },
  } as unknown as ServerResponse;
}

void describe('isolamento de identidade por sessão assinada', () => {
  void it('atribui userIds distintos para clientes diferentes sem cookie', () => {
    const reqA = { headers: {} } as SessionRequest;
    const reqB = { headers: {} } as SessionRequest;

    const idA = resolveRequestIdentity(reqA, createMockRes(), 'test-secret');
    const idB = resolveRequestIdentity(reqB, createMockRes(), 'test-secret');

    assert.notEqual(idA.userId, idB.userId);
    assert.notEqual(idA.userId, 'anonymous');
  });

  void it('preserva o mesmo userId quando o cookie assinado é reenviado', () => {
    const res1 = createMockRes();
    const first = resolveRequestIdentity(
      { headers: {} } as SessionRequest,
      res1,
      'test-secret',
    );

    const setCookie = res1.getHeader('Set-Cookie');
    const rawCookie = Array.isArray(setCookie)
      ? setCookie[0]
      : String(setCookie);
    const cookiePair = rawCookie.split(';')[0];

    const second = resolveRequestIdentity(
      { headers: { cookie: cookiePair } } as SessionRequest,
      createMockRes(),
      'test-secret',
    );

    assert.equal(second.userId, first.userId);
  });

  void it('descarta cookie adulterado e emite nova sessão isolada', () => {
    const tampered = `${SESSION_COOKIE_NAME}=00000000-0000-4000-8000-000000000000.assinatura-invalida`;
    const resolved = resolveRequestIdentity(
      { headers: { cookie: tampered } } as SessionRequest,
      createMockRes(),
      'test-secret',
    );

    assert.notEqual(resolved.userId, '00000000-0000-4000-8000-000000000000');
  });
});

void describe('autenticação híbrida com registry ativo', () => {
  void it('permite uma sessão standalone sem token e rejeita token inválido sem downgrade', () => {
    const previous = process.env;
    process.env = {
      ...previous,
      HOST_ADAPTER: 'registry',
      HOST_CONTEXT_ENABLED: '1',
      KNOWLEDGE_HOST_DEPLOYMENT_MODE: 'shared',
      OMNIA_REGISTRY_FILE: 'registry-not-read.json',
    };
    try {
      const userId = '00000000-0000-4000-8000-000000000001';
      const cookie =
        SESSION_COOKIE_NAME +
        '=' +
        createSessionCookieValue(userId, 'test-secret');
      const standalone = resolveRequestIdentity(
        { headers: { cookie } } as SessionRequest,
        createMockRes(),
        'test-secret',
      );
      assert.equal(standalone.userId, userId);
      assert.equal(standalone.integrationId, undefined);
      assert.equal(standalone.knowledgeHostId, undefined);

      const forgedHeaders = resolveRequestIdentity(
        {
          headers: {
            cookie,
            'x-omnia-system': 'attacker_system',
            'x-omnia-tenant': 'victim_tenant',
            'x-omnia-subject': 'victim_user',
            'x-omnia-host-id': 'host_agendalec',
            'x-omnia-integration-id': 'agendalec_primary',
          },
        } as unknown as SessionRequest,
        createMockRes(),
        'test-secret',
      );
      assert.equal(forgedHeaders.userId, userId);
      assert.equal(forgedHeaders.tenantId, undefined);
      assert.equal(forgedHeaders.integrationId, undefined);
      assert.equal(forgedHeaders.knowledgeHostId, undefined);
      assert.equal(forgedHeaders.hostAccount, undefined);

      assert.throws(
        () =>
          resolveRequestIdentity(
            {
              headers: {
                cookie,
                'x-omnia-tenant-token': 'not-a-v2-token',
              },
            } as unknown as SessionRequest,
            createMockRes(),
            'test-secret',
          ),
        UnauthorizedException,
      );
    } finally {
      process.env = previous;
    }
  });
});
