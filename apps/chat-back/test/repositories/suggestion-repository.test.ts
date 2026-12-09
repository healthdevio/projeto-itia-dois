import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { replaceActiveSuggestions } from '../../src/repositories/suggestion-repository.js';

void describe('suggestion-repository', () => {
  void it('executa replaceActiveSuggestions dentro de uma transação', async () => {
    const ops: string[] = [];
    const fakeDb = {
      async transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
        ops.push('tx:begin');
        const tx = {
          delete() {
            return {
              where: async () => {
                ops.push('tx:delete');
              },
            };
          },
          insert() {
            return {
              values: async () => {
                ops.push('tx:insert');
              },
            };
          },
        };
        const result = await fn(tx);
        ops.push('tx:commit');
        return result;
      },
    };

    const result = await replaceActiveSuggestions(
      'user-1',
      [{ suggestion_id: 's1', text: 'Primeira sugestão' }],
      fakeDb as any,
      'conv-1',
    );

    assert.equal(result.length, 1);
    assert.deepEqual(ops, ['tx:begin', 'tx:delete', 'tx:insert', 'tx:commit']);
  });
});
