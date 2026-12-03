import { describe, it, assert } from 'node:test';
import { strict as assertStrict } from 'node:assert';
import { protectEmbeddingInput, ProtectionError } from './protect.js';

// -------------------- Proteção integrada --------------------

describe('protection: protectEmbeddingInput (fail-safe e consistência)', () => {
  const SECRET = 'chave-secreta-de-teste';

  const envComMascaramento = {
    EMBEDDING_EXTERNAL_SEND_ENABLED: 'true',
    EMBEDDING_EXTERNAL_SEND_DEFAULT_ACTION: 'mask',
    EMBEDDING_PROTECTION_HMAC_KEY: SECRET,
    EMBEDDING_PROTECTION_BLOCK_ON_SENSITIVE: 'false',
    EMBEDDING_PROTECTION_AUDIT_ENABLED: 'false',
  };

  const envSemChave = {
    EMBEDDING_EXTERNAL_SEND_ENABLED: 'true',
    EMBEDDING_EXTERNAL_SEND_DEFAULT_ACTION: 'mask',
    EMBEDDING_PROTECTION_HMAC_KEY: undefined,
    EMBEDDING_PROTECTION_BLOCK_ON_SENSITIVE: 'false',
    EMBEDDING_PROTECTION_AUDIT_ENABLED: 'false',
  };

  const envBloqueio = {
    EMBEDDING_EXTERNAL_SEND_ENABLED: 'true',
    EMBEDDING_EXTERNAL_SEND_DEFAULT_ACTION: 'block',
    EMBEDDING_PROTECTION_HMAC_KEY: SECRET,
    EMBEDDING_PROTECTION_BLOCK_ON_SENSITIVE: 'false',
    EMBEDDING_PROTECTION_AUDIT_ENABLED: 'false',
  };

  const envAllow = {
    EMBEDDING_EXTERNAL_SEND_ENABLED: 'true',
    EMBEDDING_EXTERNAL_SEND_DEFAULT_ACTION: 'allow',
    EMBEDDING_PROTECTION_HMAC_KEY: SECRET,
    EMBEDDING_PROTECTION_BLOCK_ON_SENSITIVE: 'false',
    EMBEDDING_PROTECTION_AUDIT_ENABLED: 'false',
  };

  it('deve retornar texto sem alterações quando não há dados sensíveis (passage)', () => {
    const resultado = protectEmbeddingInput(
      'O relatório mostra vendas do mês.',
      'passage',
      envComMascaramento,
    );
    assertStrict.equal(resultado.decision, 'permit');
    assertStrict.equal(resultado.text, 'O relatório mostra vendas do mês.');
    assertStrict.equal(resultado.sensitiveItemsDetected, 0);
  });

  it('deve mascarar CPF de forma determinística em passagem (documento)', () => {
    const resultado = protectEmbeddingInput(
      'CPF 123.456.789-00',
      'passage',
      envComMascaramento,
    );
    assertStrict.equal(resultado.decision, 'mask');
    assertStrict.ok(!resultado.text.includes('123.456.789-00'));
    assertStrict.ok(!resultado.text.includes('12345678900'));
    assertStrict.ok(resultado.text.includes('CPF_REDACTED:'));
    assertStrict.equal(resultado.sensitiveItemsDetected, 1);
  });

  it('deve produzir mesma máscara para o mesmo CPF em documento e consulta (consistência RAG)', () => {
    const doc = protectEmbeddingInput(
      'CPF 123.456.789-00',
      'passage',
      envComMascaramento,
    );
    const consulta = protectEmbeddingInput(
      'CPF 12345678900',
      'query',
      envComMascaramento,
    );
    assertStrict.equal(doc.text, consulta.text);
    assertStrict.equal(doc.decision, 'mask');
    assertStrict.equal(consulta.decision, 'mask');
  });

  it('deve produzir máscaras diferentes para CPFs diferentes', () => {
    const a = protectEmbeddingInput(
      'CPF 111.111.111-11',
      'passage',
      envComMascaramento,
    );
    const b = protectEmbeddingInput(
      'CPF 222.222.222-22',
      'passage',
      envComMascaramento,
    );
    assertStrict.notEqual(a.text, b.text);
  });

  it('deve mascarar e-mail', () => {
    const resultado = protectEmbeddingInput(
      'joao@empresa.com',
      'passage',
      envComMascaramento,
    );
    assertStrict.equal(resultado.decision, 'mask');
    assertStrict.ok(!resultado.text.includes('joao@empresa.com'));
    assertStrict.ok(resultado.text.includes('EMAIL_REDACTED:'));
  });

  it('deve mascarar senha', () => {
    const resultado = protectEmbeddingInput(
      'senha=123mudar',
      'passage',
      envComMascaramento,
    );
    assertStrict.equal(resultado.decision, 'mask');
    assertStrict.ok(!resultado.text.includes('123mudar'));
    assertStrict.ok(resultado.text.includes('SENHA_REDACTED:'));
  });

  it('deve mascarar token Bearer', () => {
    const resultado = protectEmbeddingInput(
      'Bearer abc.def.ghi',
      'passage',
      envComMascaramento,
    );
    assertStrict.equal(resultado.decision, 'mask');
    assertStrict.ok(!resultado.text.includes('abc.def.ghi'));
    assertStrict.ok(resultado.text.includes('TOKEN_REDACTED:'));
  });

  it('deve mascarar credencial em URL', () => {
    const resultado = protectEmbeddingInput(
      'https://user:pass@host.com',
      'passage',
      envComMascaramento,
    );
    assertStrict.equal(resultado.decision, 'mask');
    assertStrict.ok(!resultado.text.includes('user:pass@host.com'));
  });

  // -------------------- Falha segura --------------------

  it('deve bloquear envio quando chave HMAC está ausente em modo mask (falha segura)', () => {
    assertStrict.throws(() => {
      protectEmbeddingInput('CPF 123.456.789-00', 'passage', envSemChave);
    }, ProtectionError);
  });

  it('deve bloquear envio quando defaultAction é block (mesmo sem detecções sensíveis)', () => {
    assertStrict.throws(() => {
      protectEmbeddingInput('texto sem sensíveis', 'passage', envBloqueio);
    }, ProtectionError);
  });

  it('deve bloquear envio quando defaultAction é block e há detecções', () => {
    assertStrict.throws(() => {
      protectEmbeddingInput('CPF 123.456.789-00', 'passage', envBloqueio);
    }, ProtectionError);
  });

  // -------------------- allow (configuração explícita) --------------------

  it('deve permitir envio de texto original quando defaultAction é allow (config explícita)', () => {
    const resultado = protectEmbeddingInput(
      'CPF 123.456.789-00',
      'passage',
      envAllow,
    );
    assertStrict.equal(resultado.decision, 'permit');
    assertStrict.equal(resultado.text, 'CPF 123.456.789-00');
  });

  it('deve nunca usar allow como fallback quando a proteção falha', () => {
    // Em modo allow com chave ausente não é um cenário de falha de proteção,
    // mas em modo mask com chave ausente deve lançar erro, não permitir.
    assertStrict.throws(() => {
      protectEmbeddingInput('CPF 123.456.789-00', 'passage', envSemChave);
    });
  });

  // -------------------- Preservação do original --------------------

  it('deve não alterar a string de entrada original (imutabilidade)', () => {
    const entrada = 'CPF 123.456.789-00';
    const entradaAntes = entrada;
    protectEmbeddingInput(entrada, 'passage', envComMascaramento);
    assertStrict.equal(entrada, entradaAntes);
  });
});
