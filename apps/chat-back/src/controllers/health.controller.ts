import { Controller, Get, Header, Inject } from '@nestjs/common';
import {
  ApiExtraModels,
  ApiInternalServerErrorResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  HealthService,
  type HealthStatus,
} from '../services/health/health.service.js';
import { ApiErrorDto, HealthStatusDto } from '../openapi/api-docs.dto.js';

@Controller('health')
@ApiTags('Saúde')
@ApiExtraModels(ApiErrorDto)
export class HealthController {
  constructor(
    @Inject(HealthService) private readonly healthService: HealthService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Consultar o estado da API e do banco de dados.' })
  @ApiOkResponse({
    description: 'Estado do serviço e dependência de banco.',
    type: HealthStatusDto,
  })
  status(): Promise<HealthStatus> {
    return this.healthService.getStatus();
  }

  @Get('ready')
  @Header('X-Core-Revision', process.env.APP_REVISION ?? 'local')
  @ApiOperation({
    summary: 'Verificar se a API está pronta para receber tráfego.',
  })
  @ApiOkResponse({
    description: 'Banco de dados disponível.',
    schema: {
      type: 'object',
      properties: { status: { type: 'string', enum: ['pass'] } },
      required: ['status'],
    },
  })
  @ApiServiceUnavailableResponse({
    description: 'Banco de dados indisponível.',
    schema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['fail'] },
        reason: { type: 'string', example: 'database_down' },
      },
      required: ['status', 'reason'],
    },
  })
  ready(): Promise<{ status: 'pass' }> {
    return this.healthService.assertReady();
  }

  @Get('live')
  @ApiOperation({ summary: 'Verificar se o processo da API está ativo.' })
  @ApiOkResponse({
    description: 'Processo ativo.',
    schema: {
      type: 'object',
      properties: { status: { type: 'string', enum: ['ok'] } },
      required: ['status'],
    },
  })
  live(): { status: 'ok' } {
    return this.healthService.getLiveness();
  }
}
