import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Res,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiExtraModels,
  ApiForbiddenResponse,
  ApiGatewayTimeoutResponse,
  ApiInternalServerErrorResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse as ApiDocsResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { Identity } from '../common/decorators/identity.decorator.js';
import { ChatRequestValidationPipe } from '../common/pipes/chat-request-validation.pipe.js';
import type { RequestIdentity } from '../middleware/identity.js';
import type { ApiResponse } from '../models/api-response.js';
import type { ValidatedChatRequest } from '../models/chat-request.js';
import type { ChatResponse } from '../models/chat-response.js';
import { MessageProcessingService } from '../services/message-processing/index.js';
import {
  ApiEnvelopeDto,
  ApiErrorDto,
  ChatConfigDto,
  ChatRequestDto,
  ChatResponseDto,
  SuggestionDto,
} from '../openapi/api-docs.dto.js';

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, '');
}

@Controller('api/messages')
@ApiTags('Mensagens')
@ApiExtraModels(
  ApiEnvelopeDto,
  ApiErrorDto,
  ChatRequestDto,
  ChatResponseDto,
  ChatConfigDto,
  SuggestionDto,
)
export class MessagesController {
  constructor(
    @Inject(MessageProcessingService)
    private readonly processing: MessageProcessingService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Enviar uma mensagem e receber a resposta completa.',
  })
  @ApiBody({
    type: ChatRequestDto,
    description: 'Mensagem validada pelo contrato do Chat Omnia.',
  })
  @ApiOkResponse({
    description: 'Resposta processada.',
    schema: {
      allOf: [
        { $ref: getSchemaPath(ApiEnvelopeDto) },
        {
          type: 'object',
          properties: { data: { $ref: getSchemaPath(ChatResponseDto) } },
        },
      ],
    },
  })
  @ApiBadRequestResponse({
    description: 'Corpo JSON ou contrato de mensagem inválido.',
    type: ApiErrorDto,
  })
  @ApiForbiddenResponse({
    description: 'Acesso ao contexto autorizado do Host negado.',
    type: ApiErrorDto,
  })
  @ApiDocsResponse({
    status: 502,
    description: 'Falha comunicada pelo provedor de IA.',
    type: ApiErrorDto,
  })
  @ApiGatewayTimeoutResponse({
    description: 'Tempo esgotado ao carregar o contexto do Host.',
    type: ApiErrorDto,
  })
  @ApiInternalServerErrorResponse({
    description: 'Falha interna ao processar a mensagem.',
    type: ApiErrorDto,
  })
  async create(
    @Identity() identity: RequestIdentity,
    @Body(ChatRequestValidationPipe) input: ValidatedChatRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiResponse<ChatResponse>> {
    response.setHeader('X-Request-Id', sanitizeHeaderValue(input.request_id));

    const abortController = new AbortController();
    const handleClose = () => {
      if (!response.writableEnded) {
        abortController.abort();
      }
    };
    response.on('close', handleClose);

    try {
      const data = await this.processing.processRestMessage(
        identity.userId,
        input,
        identity.tenantId,
        abortController.signal,
        identity,
      );
      return { success: true, data };
    } finally {
      response.off('close', handleClose);
    }
  }
}
