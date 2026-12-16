import { Controller, Get, Inject, Post } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiExtraModels,
  ApiInternalServerErrorResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { Identity } from '../common/decorators/identity.decorator.js';
import type { RequestIdentity } from '../middleware/identity.js';
import type { ApiResponse } from '../models/api-response.js';
import type { Conversation, ConversationView } from '../models/conversation.js';
import { ConversationsService } from '../services/conversations/conversations.service.js';
import {
  ApiEnvelopeDto,
  ApiErrorDto,
  ConversationDto,
  ConversationViewDto,
} from '../openapi/api-docs.dto.js';

@Controller('api/conversations')
@ApiTags('Conversas')
@ApiExtraModels(
  ApiEnvelopeDto,
  ApiErrorDto,
  ConversationDto,
  ConversationViewDto,
)
export class ConversationsController {
  constructor(
    @Inject(ConversationsService)
    private readonly conversationsService: ConversationsService,
  ) {}

  @Get('current')
  @ApiOperation({ summary: 'Consultar a conversa atual e o histórico.' })
  @ApiOkResponse({
    description: 'Visão atual da conversa.',
    schema: {
      allOf: [
        { $ref: getSchemaPath(ApiEnvelopeDto) },
        {
          type: 'object',
          properties: { data: { $ref: getSchemaPath(ConversationViewDto) } },
        },
      ],
    },
  })
  @ApiInternalServerErrorResponse({
    description: 'Erro interno ao consultar conversas.',
    type: ApiErrorDto,
  })
  async current(
    @Identity() identity: RequestIdentity,
  ): Promise<ApiResponse<ConversationView>> {
    const view = await this.conversationsService.getCurrentView(
      identity.userId,
    );
    return { success: true, data: view };
  }

  @Get('active')
  @ApiOperation({ summary: 'Consultar ou criar a conversa ativa.' })
  @ApiOkResponse({
    description: 'Conversa ativa da sessão.',
    schema: {
      allOf: [
        { $ref: getSchemaPath(ApiEnvelopeDto) },
        {
          type: 'object',
          properties: { data: { $ref: getSchemaPath(ConversationDto) } },
        },
      ],
    },
  })
  @ApiInternalServerErrorResponse({
    description: 'Erro interno ao consultar conversas.',
    type: ApiErrorDto,
  })
  async active(
    @Identity() identity: RequestIdentity,
  ): Promise<ApiResponse<Conversation>> {
    const conversation = await this.conversationsService.getActive(
      identity.userId,
    );
    return { success: true, data: conversation };
  }

  @Post('rotate')
  @ApiOperation({ summary: 'Encerrar a conversa ativa e iniciar outra.' })
  @ApiCreatedResponse({
    description: 'Nova conversa ativa.',
    schema: {
      allOf: [
        { $ref: getSchemaPath(ApiEnvelopeDto) },
        {
          type: 'object',
          properties: { data: { $ref: getSchemaPath(ConversationDto) } },
        },
      ],
    },
  })
  @ApiInternalServerErrorResponse({
    description: 'Erro interno ao atualizar conversas.',
    type: ApiErrorDto,
  })
  async rotate(
    @Identity() identity: RequestIdentity,
  ): Promise<ApiResponse<Conversation>> {
    const conversation = await this.conversationsService.rotate(
      identity.userId,
    );
    return { success: true, data: conversation };
  }
}
