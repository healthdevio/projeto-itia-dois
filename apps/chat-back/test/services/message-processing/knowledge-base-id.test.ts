import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { resolverKnowledgeBaseId } from '../../../src/services/message-processing/message-processing.service.js';

const ORIGINAL_ENV = process.env.KNOWLEDGE_BASE_ID_DEFAULT;

function env(valor: string | undefined): void {
  if (valor === undefined) {
    delete process.env.KNOWLEDGE_BASE_ID_DEFAULT;
  } else {
    process.env.KNOWLEDGE_BASE_ID_DEFAULT = valor;
  }
}

void describe('resolverKnowledgeBaseId', () => {
  void it('retorna undefined quando KNOWLEDGE_BASE_ID_DEFAULT não está configurada', () => {
    env(undefined);
    const resultado = resolverKnowledgeBaseId();
    assert.equal(resultado, undefined);
  });

  void it('retorna undefined quando KNOWLEDGE_BASE_ID_DEFAULT está vazia', () => {
    env('');
    const resultado = resolverKnowledgeBaseId();
    assert.equal(resultado, undefined);
  });

  void it('retorna o UUID quando configurado com um UUID válido', () => {
    env('123e4567-e89b-12d3-a456-426614174000');
    const resultado = resolverKnowledgeBaseId();
    assert.equal(resultado, '123e4567-e89b-12d3-a456-426614174000');
  });

  void it('aceita UUID com letras maiúsculas', () => {
    env('ABCDEF01-2345-6789-ABCD-DEF012345678');
    const resultado = resolverKnowledgeBaseId();
    assert.equal(resultado, 'ABCDEF01-2345-6789-ABCD-DEF012345678');
  });

  void it('ignora valor que não é um UUID válido', () => {
    env('nao-e-um-uuid');
    const resultado = resolverKnowledgeBaseId();
    assert.equal(resultado, undefined);
  });

  void it('ignora valor com tamanho incorreto', () => {
    env('123e4567-e89b-12d3-a456-42661417400');
    const resultado = resolverKnowledgeBaseId();
    assert.equal(resultado, undefined);
  });

  void it('restaura a variável de ambiente original ao final', () => {
    const antes = process.env.KNOWLEDGE_BASE_ID_DEFAULT;
    env('123e4567-e89b-12d3-a456-426614174000');
    assert.equal(
      resolverKnowledgeBaseId(),
      '123e4567-e89b-12d3-a456-426614174000',
    );
    env(antes);
    assert.equal(
      process.env.KNOWLEDGE_BASE_ID_DEFAULT,
      antes,
      'A variável de ambiente deve ser restaurada.',
    );
  });
});
