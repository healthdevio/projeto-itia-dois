import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Param,
  ParseUUIDPipe,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import { AgentConfigService } from '../services/knowledge/agent-config.js';
import {
  MemberGuard,
  type AdminRequest,
} from '../services/knowledge/knowledge-upload-authorization.js';

@Controller('api/knowledge/agents')
@ApiTags('Configuração de agentes')
@ApiHeader({ name: 'X-Omnia-Tenant-Token', required: true })
@UseGuards(MemberGuard)
export class AgentConfigController {
  constructor(
    @Inject(AgentConfigService)
    private readonly configs: AgentConfigService,
  ) {}

  @Get(':agentId/config')
  @Header('Cache-Control', 'no-store')
  async get(
    @Req() request: AdminRequest,
    @Param('agentId', ParseUUIDPipe) agentId: string,
  ) {
    return {
      success: true,
      data: await this.configs.getForAdmin(request.scope, agentId),
    };
  }

  @Put(':agentId/config')
  @Header('Cache-Control', 'no-store')
  async update(
    @Req() request: AdminRequest,
    @Param('agentId', ParseUUIDPipe) agentId: string,
    @Body() body: unknown,
  ) {
    return {
      success: true,
      data: await this.configs.updateForAdmin(request.scope, agentId, body),
    };
  }
}
