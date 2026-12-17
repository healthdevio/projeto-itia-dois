import { strict as assert } from 'node:assert';
import type { IncomingMessage } from 'node:http';
import { it } from 'node:test';
import { loadHostGateway } from '../../src/middleware/identity.js';
import { toHostPrincipal } from '../../src/services/host/host-context.service.js';

const key = 'x'.repeat(32);
const env = { HOST_GATEWAY_ID: 'host_test', HOST_GATEWAY_KEY: key };
const gateway = loadHostGateway(env)!;
const request = (extra: Record<string, string> = {}) =>
  ({
    headers: {
      authorization: 'Bearer ' + key,
      'x-omnia-subject': 'u1',
      'x-omnia-session': 's1',
      ...extra,
    },
  }) as unknown as IncomingMessage;

it('exige configuração completa e chave exclusiva', () => {
  assert.equal(loadHostGateway({}), undefined);
  assert.throws(() => loadHostGateway({ HOST_GATEWAY_ID: 'host_test' }));
  assert.throws(() => loadHostGateway({ ...env, HOST_HTTP_API_KEY: key }));
  assert.throws(() => loadHostGateway({ ...env, SESSION_SECRET: key }));
  assert.throws(() =>
    gateway(request({ authorization: 'Bearer ' + 'y'.repeat(32) })),
  );
  assert.throws(() => gateway(request({ 'x-omnia-session': '' })));
  assert.throws(() => gateway(request({ 'x-omnia-subject': 'u1,u2' })));
});

it('isola conta, sessão, tenant e emissor e ignora grants de origem externa', () => {
  const a = gateway(request());
  assert.deepEqual(
    gateway(
      request({
        cookie: 'omnia_sid=fake',
        'x-omnia-grants': 'admin',
        'x-omnia-host': 'any',
      }),
    ),
    a,
  );
  assert.deepEqual(toHostPrincipal(a), {
    user_id: 'u1',
    session_id: 's1',
    host_id: 'host_test',
  });
  for (const h of ['x-omnia-subject', 'x-omnia-session', 'x-omnia-tenant'])
    assert.notEqual(gateway(request({ [h]: 'other' })).userId, a.userId);
  assert.notEqual(
    loadHostGateway({ ...env, HOST_GATEWAY_ID: 'host_other' })!(request())
      .userId,
    a.userId,
  );
});
