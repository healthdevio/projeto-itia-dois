import {
  Controller,
  Get,
  Header,
  Req,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import {
  getVerifiedRequestIdentity,
  type RequestWithVerifiedIdentity,
} from '../middleware/identity.js';

@Controller('api/widget')
export class WidgetController {
  @Get('session')
  @Header('Cache-Control', 'no-store')
  session(@Req() req: RequestWithVerifiedIdentity) {
    const i = getVerifiedRequestIdentity(req);
    if (!i?.widget || i.widget.installation) throw new UnauthorizedException();
    return { agentId: i.widget.agentId };
  }

  @Get('installation')
  @Header('Cache-Control', 'no-store')
  async installation(@Req() req: RequestWithVerifiedIdentity) {
    const i = getVerifiedRequestIdentity(req);
    if (!i?.widget?.installation || !i.hostAccount)
      throw new ForbiddenException();
    const { agentId: id, name, active, hostName, origin } = i.widget;
    const { resolveKnowledgeSnapshot } =
      await import('../../../packages/knowledge/rag/publication-resolver.js');
    const { publications } = await resolveKnowledgeSnapshot({
      authorizedHostId: i.knowledgeHostId,
      privatePolicy: i.knowledgePolicy === 'disabled' ? 'disabled' : 'optional',
    });
    return {
      id,
      name,
      active,
      hostName,
      system: i.hostAccount.hostId,
      origins: [origin],
      requiresPublication: i.knowledgePolicy === 'required',
      published: publications.some((p) => p.scope === 'host'),
    };
  }
}
