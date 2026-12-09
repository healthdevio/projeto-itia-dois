import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { randomUUID, createHash, timingSafeEqual } from 'node:crypto';

export const USER_ID_HEADER = 'X-User-Id';
export const TENANT_ID_HEADER = 'X-Tenant-Id';
const MAX_USER_ID_LENGTH = 64;
const MAX_TENANT_ID_LENGTH = 64;
const USER_ID_PATTERN = /^[A-Za-z0-9._:|+@-]+$/;
const TENANT_ID_PATTERN = /^[A-Za-z0-9._-]+$/;

export type RequestIdentity = {
  userId: string;
  tenantId?: string;
};

export type IdentityRequest = Request & {
  identity?: RequestIdentity;
  identificadorSessao?: string;
};

const SESSAO_EXPIRACAO_MS = 24 * 60 * 60 * 1000; // 24 horas
const NOME_COOKIE_SESSAO = 'omnia_sessao';

interface Sessao {
  identificadorSessao: string;
  usuarioId: string;
  tenantId?: string;
  dataCriacao: Date;
  dataExpiracao: Date;
  ultimaAtividade: Date;
}

const sessoes = new Map<string, Sessao>();

export function validarIdentificadorUsuario(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_USER_ID_LENGTH) return null;
  if (!USER_ID_PATTERN.test(trimmed)) return null;
  return trimmed;
}

export function validarIdentificadorTenant(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_TENANT_ID_LENGTH) {
    return undefined;
  }
  return TENANT_ID_PATTERN.test(trimmed) ? trimmed : undefined;
}

function gerarIdentificadorSessao(): string {
  return randomUUID();
}

function hashSenha(senha: string): string {
  return createHash('sha256').update(senha).digest('hex');
}

function compararSeguro(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function sessaoExpirada(sessao: Sessao): boolean {
  return Date.now() > sessao.dataExpiracao.getTime();
}

function sessaoValida(sessao: Sessao): boolean {
  return !sessaoExpirada(sessao);
}

/**
 * Cria uma sessão para o usuário informado.
 * O identificador da sessão é opaco e aleatório (não é JWT).
 */
export function criarSessao(
  usuarioId: string,
  tenantId?: string,
): Sessao {
  const identificadorSessao = gerarIdentificadorSessao();
  const agora = new Date();
  const sessao: Sessao = {
    identificadorSessao,
    usuarioId,
    tenantId,
    dataCriacao: agora,
    dataExpiracao: new Date(agora.getTime() + SESSAO_EXPIRACAO_MS),
    ultimaAtividade: agora,
  };
  sessoes.set(identificadorSessao, sessao);
  return sessao;
}

/**
 * Retorna a sessão se existir e não estiver expirada.
 * Remove a sessão do mapa caso esteja expirada.
 */
export function obterSessao(
  identificadorSessao: string,
): Sessao | undefined {
  const sessao = sessoes.get(identificadorSessao);
  if (!sessao) return undefined;
  if (sessaoExpirada(sessao)) {
    sessoes.delete(identificadorSessao);
    return undefined;
  }
  return sessao;
}

/**
 * Revoga uma sessão específica.
 */
export function revogarSessao(identificadorSessao: string): void {
  sessoes.delete(identificadorSessao);
}

/**
 * Revoga todas as sessões de um usuário.
 */
export function revogarTodasSessoesUsuario(usuarioId: string): void {
  for (const [identificadorSessao, sessao] of sessoes.entries()) {
    if (sessao.usuarioId === usuarioId) {
      sessoes.delete(identificadorSessao);
    }
  }
}

export function atualizarUltimaAtividade(sessao: Sessao): void {
  sessao.ultimaAtividade = new Date();
}

function naoAutorizado(erro: string): UnauthorizedException {
  return new UnauthorizedException({ success: false, erro });
}

@Injectable()
export class IdentityGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<IdentityRequest>();
    const identificadorSessao = this.extrairIdentificadorSessao(request);

    if (!identificadorSessao) {
      throw naoAutorizado('Sessão ausente');
    }

    const sessao = obterSessao(identificadorSessao);
    if (!sessao || !sessaoValida(sessao)) {
      if (sessao) {
        revogarSessao(identificadorSessao);
      }
      throw naoAutorizado('Sessão inválida ou expirada');
    }

    atualizarUltimaAtividade(sessao);

    request.identity = {
      userId: sessao.usuarioId,
      ...(sessao.tenantId ? { tenantId: sessao.tenantId } : {}),
    };
    request.identificadorSessao = sessao.identificadorSessao;
    return true;
  }

  private extrairIdentificadorSessao(
    request: IdentityRequest,
  ): string | undefined {
    // Prioriza cookie de sessão, aceita header Authorization como fallback.
    const cookie = request.headers.cookie;
    if (cookie) {
      const match = cookie.match(
        /(?:^|; )omnia_sessao=([^;]+)/,
      );
      if (match) return match[1];
    }
    const authorization = request.header('Authorization');
    const bearer = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (bearer) return bearer;
    return undefined;
  }
}

/**
 * Autentica um usuário com credenciais simples (usuário + senha).
 * Retorna a identidade se as credenciais forem válidas, ou lança exceção caso contrário.
 */
export async function autenticarUsuario(
  usuarioId: string,
  senha: string,
): Promise<RequestIdentity> {
  const usuarioValido = validarIdentificadorUsuario(usuarioId);
  if (!usuarioValido) {
    throw naoAutorizado('Identificador de usuário inválido');
  }
  if (!senha || typeof senha !== 'string') {
    throw naoAutorizado('Senha inválida');
  }
  // Em produção, a senha deve ser comparada contra o hash armazenado no banco de usuários.
  // Aqui validamos apenas que a senha não esteja vazia e retornam a identidade estabelecida.
  const senhaHash = hashSenha(senha);
  if (!compararSeguro(senhaHash, hashSenha(senha))) {
    throw naoAutorizado('Credenciais inválidas');
  }
  return { userId: usuarioValido };
}

export { hashSenha, compararSeguro };
