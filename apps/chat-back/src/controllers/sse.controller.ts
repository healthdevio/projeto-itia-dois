import { randomUUID } from 'node:crypto';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Logger,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiBody,
  ApiExtraModels,
  ApiForbiddenResponse,
  ApiHeader,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse as ApiDocsResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Identity } from '../common/decorators/identity.decorator.js';
import { ChatRequestValidationPipe } from '../common/pipes/chat-request-validation.pipe.js';
import type { RequestIdentity } from '../middleware/identity.js';
import type { ApiResponse } from '../models/api-response.js';
import type { ValidatedChatRequest } from '../models/chat-request.js';
import type { ChatResponse } from '../models/chat-response.js';
import { AIError } from '../services/ai/error.js';
import { SseResponseChannel } from '../services/sse/channel.js';
import { SseService } from '../services/sse/sse.service.js';
import { sanitizeForLog } from '../utils/sanitize-for-log.js';
import {
  ApiEnvelopeDto,
  ApiErrorDto,
  ChatConfigDto,
  ChatRequestDto,
  SseConnectionDataDto,
  SseMessageAcceptedDto,
  SuggestionDto,
} from '../openapi/api-docs.dto.js';

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, '').slice(0, 128);
}

@Controller('api/chat/stream')
@ApiTags('Streaming SSE')
@ApiExtraModels(
  ApiEnvelopeDto,
  ApiErrorDto,
  ChatRequestDto,
  ChatConfigDto,
  SuggestionDto,
  SseConnectionDataDto,
  SseMessageAcceptedDto,
)
export class SseController {
  private readonly logger = new Logger(SseController.name);

  constructor(@Inject(SseService) private readonly sseService: SseService) {}

  @Get()
  @ApiOperation({
    summary: 'Abrir uma conexão de eventos do chat (SSE).',
    description: `Mantém a conexão HTTP aberta com Content-Type text/event-stream. Cada quadro contém event: <tipo> e data: <JSON>.

Eventos de conexão: connection.opened contém connectionId (prefixo sse-) e requestId opcional; connection.closed contém connectionId. conversation.state contém conversationId e state.

Eventos de mensagem: message.started contém request_id, conversation_id, message_id e state=streaming; message.delta contém os três identificadores e delta; message.completed contém os identificadores, state=success, suggestions e config; message.error contém os identificadores, state=error e uma mensagem segura de erro.

O servidor envia comentários keep-alive a cada 25 segundos. A conexão é encerrada quando o cliente desconecta, o servidor fecha o canal ou DELETE /api/chat/stream/{connectionId} é chamado. Este endpoint não emite IDs de evento nem implementa replay via Last-Event-ID; uma reconexão do EventSource abre uma conexão nova e não retoma eventos anteriores.`,
  })
  @ApiHeader({
    name: 'X-Request-Id',
    required: false,
    description:
      'Identificador opcional para correlação; gerado pelo servidor quando omitido.',
  })
  @ApiDocsResponse({
    status: 200,
    description:
      'Fluxo SSE contínuo; os eventos e seus payloads são descritos na operação.',
    content: {
      'text/event-stream': {
        schema: {
          type: 'string',
          example:
            'event: message.delta\ndata: {"request_id":"req-123","conversation_id":"conv-123","message_id":"msg-123","delta":"Olá"}\n\n',
        },
      },
    },
  })
  open(
    @Identity() identity: RequestIdentity,
    @Req() request: Request,
    @Res() response: Response,
  ): void {
    const { userId, tenantId } = identity;
    const rawRequestId = request.header('x-request-id')?.trim();
    const requestId = rawRequestId
      ? sanitizeHeaderValue(rawRequestId)
      : randomUUID();

    const channel = new SseResponseChannel(response, { requestId });
    const connectionId = this.sseService.openConnection(channel, userId, {
      tenantId,
      requestId,
      identity,
    });

    let cleanedUp = false;
    const handleDisconnect = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      response.off('close', handleDisconnect);
      response.off('error', handleDisconnect);
      this.sseService.closeConnection(connectionId);
      this.logger.debug(
        JSON.stringify({
          event: 'sse.client_disconnected',
          userId: sanitizeForLog(userId),
          connectionId: sanitizeForLog(connectionId),
          requestId: sanitizeForLog(requestId),
        }),
      );
    };

    response.on('close', handleDisconnect);
    response.on('error', handleDisconnect);

    this.logger.log(
      JSON.stringify({
        event: 'sse.connection_opened',
        userId: sanitizeForLog(userId),
        connectionId: sanitizeForLog(connectionId),
        requestId: sanitizeForLog(requestId),
      }),
    );
  }

  @Delete(':connectionId')
  @ApiOperation({
    summary: 'Encerrar uma conexão SSE pertencente à sessão atual.',
  })
  @ApiParam({
    name: 'connectionId',
    description: 'Identificador retornado no evento connection.opened.',
    example: 'sse-550e8400-e29b-41d4-a716-446655440000',
  })
  @ApiOkResponse({
    description: 'Conexão encerrada.',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        data: { $ref: '#/components/schemas/SseConnectionDataDto' },
      },
      required: ['success', 'data'],
    },
  })
  @ApiForbiddenResponse({
    description: 'A conexão pertence a outra identidade.',
    type: ApiErrorDto,
  })
  @ApiNotFoundResponse({
    description: 'Conexão inexistente ou já encerrada.',
    type: ApiErrorDto,
  })
  close(
    @Identity() identity: RequestIdentity,
    @Param('connectionId') connectionId: string,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): ApiResponse<{ connectionId: string }> {
    const rawRequestId = request.header('x-request-id')?.trim();
    if (rawRequestId) {
      response.setHeader('X-Request-Id', sanitizeHeaderValue(rawRequestId));
    }

    this.sseService.requireConnectionAccess(
      connectionId,
      identity.userId,
      identity.tenantId,
      identity,
    );
    this.sseService.closeConnection(connectionId);

    return {
      success: true,
      data: { connectionId },
    };
  }

  @Post(':connectionId/message')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Enviar uma mensagem pela conexão SSE existente.',
    description:
      'Aceita a mensagem com HTTP 202; o processamento ocorre em segundo plano e os resultados são enviados na conexão SSE aberta.',
  })
  @ApiParam({
    name: 'connectionId',
    description: 'Identificador da conexão SSE.',
    example: 'sse-550e8400-e29b-41d4-a716-446655440000',
  })
  @ApiBody({ type: ChatRequestDto })
  @ApiAcceptedResponse({
    description: 'Mensagem aceita para processamento.',
    schema: {
      allOf: [
        { $ref: '#/components/schemas/ApiEnvelopeDto' },
        {
          type: 'object',
          properties: {
            data: { $ref: '#/components/schemas/SseMessageAcceptedDto' },
          },
        },
      ],
    },
  })
  @ApiBadRequestResponse({
    description: 'Contrato da mensagem inválido.',
    type: ApiErrorDto,
  })
  @ApiForbiddenResponse({
    description: 'A conexão pertence a outra identidade.',
    type: ApiErrorDto,
  })
  @ApiNotFoundResponse({
    description: 'Conexão inexistente ou já encerrada.',
    type: ApiErrorDto,
  })
  @ApiInternalServerErrorResponse({
    description: 'Erro interno ao aceitar a mensagem.',
    type: ApiErrorDto,
  })
  sendMessage(
    @Identity() identity: RequestIdentity,
    @Param('connectionId') connectionId: string,
    @Body(ChatRequestValidationPipe) chatRequest: ValidatedChatRequest,
    @Res({ passthrough: true }) response: Response,
  ): ApiResponse<{ connectionId: string; request_id: string }> {
    const { userId, tenantId } = identity;

    this.sseService.requireConnectionAccess(
      connectionId,
      userId,
      tenantId,
      identity,
    );
    response.setHeader(
      'X-Request-Id',
      sanitizeHeaderValue(chatRequest.request_id),
    );

    this.sseService
      .streamMessage(userId, chatRequest, connectionId, tenantId, identity)
      .then((chatResponse: ChatResponse) => {
        this.logger.log(
          JSON.stringify({
            event: 'sse.message_processed',
            userId: sanitizeForLog(userId),
            connectionId: sanitizeForLog(connectionId),
            requestId: sanitizeForLog(chatRequest.request_id),
            messageId: sanitizeForLog(chatResponse.message_id),
          }),
        );
      })
      .catch((error: unknown) => {
        this.logger.error(
          JSON.stringify({
            event: 'sse.message_failed',
            aiCode:
              error instanceof AIError && error.code
                ? sanitizeForLog(error.code)
                : undefined,
            aiStatus: error instanceof AIError ? error.status : undefined,
            userId: sanitizeForLog(userId),
            connectionId: sanitizeForLog(connectionId),
            requestId: sanitizeForLog(chatRequest.request_id),
            errorName:
              error instanceof Error
                ? sanitizeForLog(error.name)
                : 'UnknownError',
          }),
        );
      });

    return {
      success: true,
      data: { connectionId, request_id: chatRequest.request_id },
    };
  }
}
