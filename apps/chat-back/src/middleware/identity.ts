/**
 * Identidade temporária enquanto o projeto não define o novo mecanismo
 * de autenticação. Todas as requisições públicas compartilham este usuário.
 */
export type RequestIdentity = {
  userId: string;
  tenantId?: string;
};

export const ANONYMOUS_IDENTITY: RequestIdentity = {
  userId: 'anonymous',
};
