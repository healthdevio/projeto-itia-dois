import assert from 'node:assert/strict';
import type { ServerResponse } from 'node:http';
import { describe, it } from 'node:test';

import {
  SESSION_COOKIE_NAME,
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
