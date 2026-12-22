import test from 'node:test';
import assert from 'node:assert/strict';
import { documentChanges } from '../src/adminDocuments.ts';
const doc = (key: string, release = 'r1', version = '1') => ({
  key,
  release,
  version,
  title: key,
  id: key + release,
});
test('painel compara por origem e versão, sem confundir cópias com novos arquivos', () => {
  const docs = [
    doc('A'),
    doc('B'),
    doc('C'),
    doc('A', 'r2', '2'),
    doc('B', 'r2'),
    doc('D', 'r2'),
  ];
  assert.deepEqual(
    documentChanges(docs, 'r1', 'r2').rows.map((r) => r.label),
    [
      'Substituição prevista de A',
      'Publicado',
      'Novo · não publicado',
      'Remoção prevista',
    ],
  );
  assert.ok(
    documentChanges(docs, 'r2').rows.every(
      (r) => !r.removed && r.label === 'Publicado',
    ),
  );
  assert.equal(
    documentChanges(docs, 'r1', 'r3').rows.filter((r) => r.removed).length,
    3,
  );
});
