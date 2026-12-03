import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ANONYMOUS_IDENTITY } from '../../src/middleware/identity.js';

void describe('identidade temporária sem autenticação', () => {
  void it('usa uma identidade anônima compartilhada', () => {
    assert.deepEqual(ANONYMOUS_IDENTITY, { userId: 'anonymous' });
  });
});
