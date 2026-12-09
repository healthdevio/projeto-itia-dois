import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  TENANT_ID_HEADER,
  USER_ID_HEADER,
  criarSessao,
  obterSessao,
  revogarSessao,
  revogarTodasSessoesUsuario,
  validarIdentificadorTenant,
  validarIdentificadorUsuario,
} from '../../src/middleware/identity.js';

describe('validarIdentificadorUsuario', () => {
  it('aceita id opaco, email e identificador de provedor de identidade', () => {
    for (const value of ['u_123', 'ana@exemplo.com', 'auth0|abc123']) {
      assert.equal(
        validarIdentificadorUsuario(value),
        value,
        value,
      );
    }
  });

  it('ignora espaço nas pontas', () => {
    assert.equal(validarIdentificadorUsuario('  ana  '), 'ana');
  });

  it('recusa id vazio ou só com espaço', () => {
    for (const value of ['', '   ', undefined, null]) {
      assert.equal(
        validarIdentificadorUsuario(value),
        null,
        String(value),
      );
    }
  });

  it('recusa id com caractere fora do alfabeto aceito', () => {
    for (const value of ['ana maria', 'ana/maria', 'ana<script>', 'ana#1']) {
      assert.equal(validarIdentificadorUsuario(value), null, value);
    }
  });

  it('recusa id acima do limite, para não virar chave de banco gigante', () => {
    assert.equal(
      validarIdentificadorUsuario('a'.repeat(64)),
      'a'.repeat(64),
    );
    assert.equal(validarIdentificadorUsuario('a'.repeat(65)), null);
  });

  it('recusa valor que não é string', () => {
    assert.equal(
      validarIdentificadorUsuario(42 as unknown as string),
      null,
    );
  });
});

describe('validarIdentificadorTenant', () => {
  it('aceita id alfanumérico com ponto, hífen e sublinhado', () => {
    for (const value of ['acme', 'acme-1', 'acme_1', 'acme.br']) {
      assert.equal(validarIdentificadorTenant(value), value, value);
    }
  });

  it('recusa tenant malformado em vez de derrubar a requisição', () => {
    // O tenant escolhe a persona, não concede acesso: um header estragado
    // significa "use o prompt padrão", nunca 401.
    for (const value of ['acme|1', 'acme/1', 'auth0|abc123', 'a b']) {
      assert.equal(validarIdentificadorTenant(value), undefined, value);
    }
  });

  it('trata ausente e vazio como "sem tenant"', () => {
    assert.equal(validarIdentificadorTenant(undefined), undefined);
    assert.equal(validarIdentificadorTenant(''), undefined);
    assert.equal(validarIdentificadorTenant('  '), undefined);
  });

  it('recusa tenant acima do limite', () => {
    assert.equal(
      validarIdentificadorTenant('a'.repeat(64)),
      'a'.repeat(64),
    );
    assert.equal(validarIdentificadorTenant('a'.repeat(65)), undefined);
  });
});

describe('nomes dos headers', () => {
  it('mantém o contrato de identidade documentado', () => {
    assert.equal(USER_ID_HEADER, 'X-User-Id');
    assert.equal(TENANT_ID_HEADER, 'X-Tenant-Id');
  });
});

describe('gerenciamento de sessões', () => {
  it('cria uma sessão com identificador opaco e aleatório', () => {
    const sessao = criarSessao('usuario-1', 'tenant-1');

    assert.equal(sessao.usuarioId, 'usuario-1');
    assert.equal(sessao.tenantId, 'tenant-1');
    assert.match(sessao.identificadorSessao, /^[0-9a-f-]{36}$/);
    assert.ok(sessao.dataCriacao instanceof Date);
    assert.ok(sessao.dataExpiracao instanceof Date);
    assert.ok(sessao.ultimaAtividade instanceof Date);
    assert.ok(sessao.dataExpiracao.getTime() > sessao.dataCriacao.getTime());
  });

  it('cria sessão sem tenant quando não informado', () => {
    const sessao = criarSessao('usuario-1');

    assert.equal(sessao.usuarioId, 'usuario-1');
    assert.equal(sessao.tenantId, undefined);
  });

  it('obtém a sessão recém-criada', () => {
    const criada = criarSessao('usuario-2', 'tenant-2');
    const obtida = obterSessao(criada.identificadorSessao);

    assert.ok(obtida);
    assert.equal(obtida!.usuarioId, 'usuario-2');
    assert.equal(obtida!.tenantId, 'tenant-2');
  });

  it('retorna undefined para identificador de sessão inexistente', () => {
    assert.equal(obterSessao('sessao-inexistente'), undefined);
  });

  it('revoga uma sessão específica', () => {
    const sessao = criarSessao('usuario-3');
    revogarSessao(sessao.identificadorSessao);
    assert.equal(obterSessao(sessao.identificadorSessao), undefined);
  });

  it('revoga todas as sessões de um usuário', () => {
    const s1 = criarSessao('usuario-4', 'tenant-4');
    const s2 = criarSessao('usuario-4', 'tenant-4');
    criarSessao('outro-usuario', 'tenant-5');

    revogarTodasSessoesUsuario('usuario-4');

    assert.equal(obterSessao(s1.identificadorSessao), undefined);
    assert.equal(obterSessao(s2.identificadorSessao), undefined);
    // Sessão de outro usuário deve continuar ativa
    const s3 = criarSessao('outro-usuario', 'tenant-5');
    assert.ok(obterSessao(s3.identificadorSessao));
  });
});
