/**
 * Identidade temporária enquanto o projeto não define o novo mecanismo
 * de autenticação. Todas as requisições públicas compartilham este usuário.
 */
export type RequestIdentity = {
  userId: string;
  tenantId?: string;
  /** Host claim populated only by trusted authentication/authorization middleware. */
  knowledgeHostId?: string;
};

/** Server-side request slot. It cannot be populated from JSON, query, or headers. */
export const VERIFIED_REQUEST_IDENTITY = Symbol('omnia.verified-request-identity');

export interface RequestWithVerifiedIdentity {
  [VERIFIED_REQUEST_IDENTITY]?: RequestIdentity;
}

export function attachVerifiedRequestIdentity(
  request: RequestWithVerifiedIdentity,
  identity: RequestIdentity,
): void {
  request[VERIFIED_REQUEST_IDENTITY] = identity;
}

export function getVerifiedRequestIdentity(
  request: RequestWithVerifiedIdentity,
): RequestIdentity | undefined {
  const identity = request[VERIFIED_REQUEST_IDENTITY];
  if (!identity || typeof identity.userId !== 'string' || !identity.userId.trim()) {
    return undefined;
  }
  return identity;
}

export const ANONYMOUS_IDENTITY: RequestIdentity = {
  userId: 'anonymous',
};
