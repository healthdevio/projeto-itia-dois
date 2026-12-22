import {
  Controller,
  Get,
  Header,
  Inject,
  Optional,
  Req,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import {
  getVerifiedRequestIdentity,
  type RequestWithVerifiedIdentity,
} from '../middleware/identity.js';
import { AgentConfigService } from '../services/knowledge/agent-config.js';
import { readPublicAgentConfig } from '../../../packages/sdk/src/agent-config.js';

@Controller('api/widget')
export class WidgetController {
  constructor(
    @Optional()
    @Inject(AgentConfigService)
    private readonly configs?: AgentConfigService,
  ) {}

  private async publicConfig(
    identity: NonNullable<ReturnType<typeof getVerifiedRequestIdentity>>,
  ) {
    if (!this.configs)
      return readPublicAgentConfig(null, identity.widget?.name);
    return this.configs.getPublic(identity);
  }

  @Get('session')
  @Header('Cache-Control', 'no-store')
  async session(@Req() req: RequestWithVerifiedIdentity) {
    const i = getVerifiedRequestIdentity(req);
    if (!i?.widget || i.widget.installation) throw new UnauthorizedException();
    return { agentId: i.widget.agentId, config: await this.publicConfig(i) };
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
      config: await this.publicConfig(i),
    };
  }
}
