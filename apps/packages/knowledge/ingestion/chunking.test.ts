import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunkSource } from './chunking.js';

test('divide orientação integral sem perda, alteração ou quebra de surrogate', () => {
  const source = `## Regra\n\n${'á😀 informação preservada. '.repeat(1000)}`;
  const chunks = chunkSource(source, {
    category: 'mandatory_global_guidance',
    maxChars: 256,
  });
  assert.ok(chunks.length > 1);
  assert.equal(chunks.map((chunk) => chunk.content).join(''), source);
  assert.ok(
    chunks.every((chunk) => chunk.category === 'mandatory_global_guidance'),
  );
  assert.ok(chunks.every((chunk, index) => chunk.index === index));
});

test('aceita fonte complementar e recusa limite inválido', () => {
  assert.equal(
    chunkSource('fonte', { category: 'complementary' })[0]?.content,
    'fonte',
  );
  assert.throws(() =>
    chunkSource('fonte', { category: 'complementary', maxChars: 10 }),
  );
});
