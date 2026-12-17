import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  isUniqueViolation,
  loadHistory,
  rotateConversation,
} from '../../src/repositories/conversation-repository.js';

void describe('conversation-repository', () => {
  void it('detecta violação de unicidade encapsulada pelo Drizzle', () => {
    const postgresError = Object.assign(new Error('duplicate key'), {
      code: '23505',
      constraint: 'conversations_user_single_active_idx',
    });
    const drizzleError = new Error('query failed', { cause: postgresError });

    assert.equal(isUniqueViolation(drizzleError), true);
    assert.equal(
      isUniqueViolation(drizzleError, 'conversations_user_single_active_idx'),
      true,
    );
    assert.equal(
      isUniqueViolation(drizzleError, 'unrelated_unique_idx'),
      false,
    );
  });

  void it('não classifica outros erros como violação de unicidade', () => {
    const postgresError = Object.assign(new Error('connection failed'), {
      code: '08006',
    });

    assert.equal(isUniqueViolation(postgresError), false);
  });

  void it('executa rotateConversation dentro de uma única transação', async () => {
    const ops: string[] = [];
    const fakeDb = {
      async transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
        ops.push('tx:begin');
        const tx = {
          execute: async () => {
            ops.push('tx:lock');
          },
          update() {
            return {
              set: () => ({
                where: async () => {
                  ops.push('tx:update');
                },
              }),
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

    const created = await rotateConversation('user-1', fakeDb as any);

    assert.equal(created.state, 'idle');
    assert.deepEqual(created.messages, []);
    assert.deepEqual(ops, [
      'tx:begin',
      'tx:lock',
      'tx:update',
      'tx:insert',
      'tx:commit',
    ]);
  });

  void it('carrega histórico e mensagens em lote sem N+1', async () => {
    let selectCalls = 0;
    const convRows = [
      {
        id: 'conv-1',
        userId: 'user-1',
        state: 'idle',
        isActive: false,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-02T00:00:00.000Z'),
      },
      {
        id: 'conv-2',
        userId: 'user-1',
        state: 'idle',
        isActive: false,
        createdAt: new Date('2026-01-03T00:00:00.000Z'),
        updatedAt: new Date('2026-01-04T00:00:00.000Z'),
      },
    ];
    const msgRows = [
      {
        conversationId: 'conv-1',
        messageId: 'm1',
        role: 'user',
        content: 'olá',
        origin: 'frontend',
        metadata: null,
        date: new Date('2026-01-01T00:01:00.000Z'),
      },
      {
        conversationId: 'conv-2',
        messageId: 'm2',
        role: 'assistant',
        content: 'oi',
        origin: 'ai',
        metadata: null,
        date: new Date('2026-01-03T00:01:00.000Z'),
      },
    ];

    const fakeDb = {
      select() {
        selectCalls += 1;
        const callIndex = selectCalls;
        return {
          from: () => ({
            where: () => ({
              orderBy: (..._args: unknown[]) =>
                callIndex === 1
                  ? { limit: async () => convRows }
                  : Promise.resolve(msgRows),
            }),
          }),
        };
      },
    };

    const history = await loadHistory('user-1', 10, fakeDb as any);

    assert.equal(selectCalls, 2);
    assert.equal(history.length, 2);
    assert.equal(history[0]!.messages[0]!.message, 'olá');
    assert.equal(history[1]!.messages[0]!.message, 'oi');
  });
});
