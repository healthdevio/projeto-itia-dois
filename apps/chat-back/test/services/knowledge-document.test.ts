import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readBoundedRegularFile } from '../../src/db/knowledge-document.js';

test('readBoundedRegularFile reads a regular file within the limit', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'omnia-knowledge-document-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'approved.md');
  await writeFile(path, 'approved content');

  assert.deepEqual(
    await readBoundedRegularFile(path, 32),
    Buffer.from('approved content'),
  );
});

test('readBoundedRegularFile rejects empty, oversized and non-file paths', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'omnia-knowledge-document-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const empty = join(directory, 'empty.md');
  const oversized = join(directory, 'oversized.md');
  const nested = join(directory, 'nested');
  await writeFile(empty, '');
  await writeFile(oversized, '12345');
  await mkdir(nested);

  await assert.rejects(readBoundedRegularFile(empty, 8), /arquivo regular/);
  await assert.rejects(readBoundedRegularFile(oversized, 4), /arquivo regular/);
  await assert.rejects(readBoundedRegularFile(nested, 8));
});
