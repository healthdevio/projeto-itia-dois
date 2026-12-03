import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isUniqueViolation } from '../../src/repositories/conversation-repository.js';

void describe('conversation-repository', () => {
  void it('detecta violação de unicidade encapsulada pelo Drizzle', () => {
    const postgresError = Object.assign(new Error('duplicate key'), {
      code: '23505',
    });
    const drizzleError = new Error('query failed', { cause: postgresError });

    assert.equal(isUniqueViolation(drizzleError), true);
  });

  void it('não classifica outros erros como violação de unicidade', () => {
    const postgresError = Object.assign(new Error('connection failed'), {
      code: '08006',
    });

    assert.equal(isUniqueViolation(postgresError), false);
  });
});
