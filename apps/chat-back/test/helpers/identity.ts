import { criarSessao } from '../../src/middleware/identity.js';

const USUARIO_TESTE = 'usuario-teste';
const TENANT_TESTE = 'tenant-teste';

/**
 * Cria uma sessão de teste e retorna o cabeçalho de autorização (Bearer)
 * com o identificador de sessão opaco. Não utiliza JWT nem OIDC.
 */
export async function autorizacaoSessao(
  usuarioId = USUARIO_TESTE,
  tenantId = TENANT_TESTE,
) {
  const sessao = criarSessao(usuarioId, tenantId);
  return {
    Authorization: `Bearer ${sessao.identificadorSessao}`,
    identificadorSessao: sessao.identificadorSessao,
  };
}

/**
 * Retorna um cookie de sessão para ser enviado em requisições de teste.
 */
export function cookieSessao(identificadorSessao: string): string {
  return `${NOME_COOKIE_SESSAO}=${identificadorSessao}`;
}

const NOME_COOKIE_SESSAO = 'omnia_sessao';

export { NOME_COOKIE_SESSAO, USUARIO_TESTE, TENANT_TESTE };
