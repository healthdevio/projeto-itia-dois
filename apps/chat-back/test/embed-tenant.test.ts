import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { it } from 'node:test';
import { verifyEmbedToken } from '../src/middleware/identity.js';

it('valida assinatura, tenant, validade e modo compartilhado', () => {
  const secret = 'a'.repeat(32);
  const env = {
    KNOWLEDGE_HOST_DEPLOYMENT_MODE: 'shared',
    OMNIA_EMBED_TENANTS: JSON.stringify({
      loja: { secret, hostId: 'host_shop' },
      outro: { secret, hostId: 'host_other' },
    }),
  };
  function sign(exp: number) {
    const body = 'loja.u42.' + exp;
    return (
      body + '.' + createHmac('sha256', secret).update(body).digest('base64url')
    );
  }
  const now = Math.floor(Date.now() / 1000);
  const token = sign(now + 600);
  assert.deepEqual(verifyEmbedToken(token, env), {
    userId:
      'embed:' +
      createHash('sha256')
        .update(JSON.stringify(['host_shop', 'loja', 'u42']))
        .digest('base64url'),
    tenantId: 'loja',
    knowledgeHostId: 'host_shop',
  });
  assert.equal(
    verifyEmbedToken(token.replace('loja', 'outro'), env),
    undefined,
  );
  assert.equal(verifyEmbedToken(sign(now - 1), env), undefined);
  assert.equal(verifyEmbedToken(token, {}), undefined);
});
