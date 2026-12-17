import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCanonicalGuidance, parseCanonicalGuidance } from './source.js';

test('carrega a fonte original integral e reconhece a estrutura aprovada', async () => {
  const source = await loadCanonicalGuidance();
  assert.equal(
    source.sha256,
    '233d1e857b0dc164b4ab2ed692297ef35a216a021f5fa2d92500d5655d0c4130',
  );
  assert.equal(source.sectionNumbers.length, 33);
  assert.equal(source.pillarNumbers.length, 6);
  assert.equal(source.goldenRuleNumbers.length, 15);
  assert.equal(source.bytes.toString('utf8'), source.text);
  assert.equal(source.sha256.length, 64);
});

test('rejeita alteração inesperada por hash e estrutura incompleta', async () => {
  const source = await loadCanonicalGuidance();
  assert.throws(
    () =>
      parseCanonicalGuidance(source.bytes, { expectedSha256: '0'.repeat(64) }),
    /Hash SHA-256 inesperado/,
  );
  assert.throws(
    () => parseCanonicalGuidance(Buffer.from('# Pilar 1 --- Incompleto')),
    /Estrutura inválida/,
  );
});
