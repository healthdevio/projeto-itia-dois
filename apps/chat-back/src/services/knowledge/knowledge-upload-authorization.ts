import {
  ForbiddenException,
  UnauthorizedException,
  type ExecutionContext,
  Injectable,
} from '@nestjs/common';
import {
  getVerifiedRequestIdentity,
  type RequestIdentity,
  type RequestWithVerifiedIdentity,
} from '../../middleware/identity.js';
import type { Scope } from './draft.js';
import { directScope } from './admin-session.js';
import { z } from 'zod';

const grants = z.array(
  z
    .object({
      integration: z.string(),
      tenant: z.string(),
      host: z.string(),
      subject: z.string(),
      role: z.enum(['admin', 'editor', 'viewer']),
    })
    .strict(),
);
export function authorize(
  i: RequestIdentity | undefined,
  host?: string,
  write = false,
  admin = false,
  config = process.env.KNOWLEDGE_MEMBERS,
) {
  if (
    !i?.integrationId ||
    i.widget ||
    !i.hostAccount?.subject ||
    !i.hostAccount.sessionId ||
    !i.tenantId
  )
    throw new UnauthorizedException('Entre pelo sistema de origem.');
  const registryHost = i.knowledgeHostId;
  const matches = grants
    .parse(JSON.parse(config || '[]'))
    .filter(
      (g) =>
        g.integration === i.integrationId &&
        g.tenant === i.tenantId &&
        g.host === registryHost &&
        g.subject === i.hostAccount?.subject,
    );
  const grant = matches[0];
  if (
    !registryHost ||
    !/^host_[a-zA-Z0-9_-]+$/.test(registryHost) ||
    !grant ||
    matches.length !== 1 ||
    (write && grant.role === 'viewer') ||
    (admin && grant.role !== 'admin')
  )
    throw new ForbiddenException('Você não tem permissão para esta operação.');
  return {
    tenant: i.tenantId,
    host: host ?? registryHost,
    registryHost,
    actor: i.userId,
    role: grant.role,
  };
}
export type AdminRequest = RequestWithVerifiedIdentity & {
  scope: Scope;
  headers: Record<string, string>;
  method: string;
};
@Injectable()
export class MemberGuard {
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AdminRequest>();
    const write = !['GET', 'HEAD'].includes(req.method);
    const admin = ['publish', 'createHost', 'abandon'].includes(
      ctx.getHandler().name,
    );
    if (req.headers['x-omnia-admin'] !== undefined) {
      req.scope = await directScope(req);
      if (
        (write && req.scope.role === 'viewer') ||
        (admin && req.scope.role !== 'admin')
      )
        throw new ForbiddenException();
    } else {
      req.scope = authorize(
        getVerifiedRequestIdentity(req),
        req.headers['x-knowledge-host'],
        write,
        admin,
      );
    }
    const expectedActor = req.headers['x-knowledge-actor'];
    if (expectedActor !== undefined && expectedActor !== req.scope.actor)
      throw new UnauthorizedException('Conta alterada. Reabra o painel.');
    return true;
  }
}
