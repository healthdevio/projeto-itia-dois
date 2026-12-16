import assert from 'node:assert/strict';
import { it } from 'node:test';
import { assertDisposableKnowledgeDatabase } from './isolation.js';

const validNonce = 'a'.repeat(48);

it('bloqueia antes de conectar quando existe apenas o marcador antigo', async () => {
  await assert.rejects(
    assertDisposableKnowledgeDatabase({ KNOWLEDGE_TEST_DATABASE: '1' }),
    /Atestado de banco descartável ausente/,
  );
});

it('rejeita banco persistente ou fora de loopback antes de abrir conexão', async () => {
  const base = {
    KNOWLEDGE_TEST_DATABASE: '1',
    KNOWLEDGE_TEST_DATABASE_NAME: `omnia_knowledge_test_${'b'.repeat(12)}`,
    KNOWLEDGE_TEST_DATABASE_NONCE: validNonce,
  };
  await assert.rejects(
    assertDisposableKnowledgeDatabase({
      ...base,
      DATABASE_URL: `postgresql://user:secret@db.example.com:5432/${base.KNOWLEDGE_TEST_DATABASE_NAME}`,
    }),
    /destino não corresponde/,
  );
  await assert.rejects(
    assertDisposableKnowledgeDatabase({
      ...base,
      DATABASE_URL: 'postgresql://user:secret@127.0.0.1:5432/production',
    }),
    /destino não corresponde/,
  );
});

it('recusa nome e nonce que não foram emitidos pelo harness', async () => {
  await assert.rejects(
    assertDisposableKnowledgeDatabase({
      KNOWLEDGE_TEST_DATABASE: '1',
      KNOWLEDGE_TEST_DATABASE_NAME: 'shared_test',
      KNOWLEDGE_TEST_DATABASE_NONCE: validNonce,
      DATABASE_URL: 'postgresql://user:secret@127.0.0.1:5432/shared_test',
    }),
    /Atestado de banco descartável inválido/,
  );
});
