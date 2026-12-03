import { randomUUID } from 'node:crypto';
import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Logger,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Identity } from '../common/decorators/identity.decorator.js';
import { IdentityGuard, type RequestIdentity } from '../middleware/identity.js';
import type { ApiResponse } from '../models/api-response.js';
import {
  validateChatRequest,
  type ChatRequest,
} from '../models/chat-request.js';
import type { ChatResponse } from '../models/chat-response.js';
import { SseResponseChannel } from '../services/sse/channel.js';
import { SseService } from '../services/sse/sse.service.js';
import { sanitizeForLog } from '../utils/sanitize-for-log.js';

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, '').slice(0, 128);
}

@Controller('api/chat/stream')
@UseGuards(IdentityGuard)
export class SseController {
  private readonly logger = new Logger(SseController.name);

  constructor(@Inject(SseService) private readonly sseService: SseService) {}

  @Get()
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
  close(
    @Identity() identity: RequestIdentity,
    @Param('connectionId') connectionId: string,
    @Req() request: Request,
    @Res() response: Response,
  ): Response {
    const { userId, tenantId } = identity;
    const rawRequestId = request.header('x-request-id')?.trim();
    if (rawRequestId) {
      response.setHeader('X-Request-Id', sanitizeHeaderValue(rawRequestId));
    }

    const access = this.sseService.assertConnectionAccess(
      connectionId,
      userId,
      tenantId,
    );
    if (!access.ok) {
      const status = access.error.code === 'CONNECTION_NOT_OWNER' ? 403 : 404;
      const body: ApiResponse = {
        success: false,
        error:
          access.error.code === 'CONNECTION_NOT_OWNER'
            ? 'Conexão SSE não pertence a este usuário'
            : 'Conexão SSE não encontrada ou já encerrada',
      };
      return response.status(status).json(body);
    }

    this.sseService.closeConnection(connectionId);
    const body: ApiResponse<{ connectionId: string }> = {
      success: true,
      data: { connectionId },
    };
    return response.status(200).json(body);
  }

  @Post(':connectionId/message')
  sendMessage(
    @Identity() identity: RequestIdentity,
    @Param('connectionId') connectionId: string,
    @Body() parsed: unknown,
    @Res() response: Response,
  ): Response {
    const { userId, tenantId } = identity;

    const access = this.sseService.assertConnectionAccess(
      connectionId,
      userId,
      tenantId,
    );
    if (!access.ok) {
      const status = access.error.code === 'CONNECTION_NOT_OWNER' ? 403 : 404;
      const body: ApiResponse = {
        success: false,
        error:
          access.error.code === 'CONNECTION_NOT_OWNER'
            ? 'Conexão SSE não pertence a este usuário'
            : 'Conexão SSE não encontrada ou já encerrada',
      };
      return response.status(status).json(body);
    }

    const requestValidation = validateChatRequest(parsed);
    if (!requestValidation.ok) {
      const body: ApiResponse = {
        success: false,
        error: requestValidation.error,
      };
      return response.status(400).json(body);
    }

    const chatRequest: ChatRequest = requestValidation.data;
    response.setHeader(
      'X-Request-Id',
      sanitizeHeaderValue(chatRequest.request_id),
    );

    this.sseService
      .streamMessage(userId, chatRequest, connectionId, tenantId)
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

    const body: ApiResponse<{ connectionId: string; request_id: string }> = {
      success: true,
      data: { connectionId, request_id: chatRequest.request_id },
    };
    return response.status(202).json(body);
  }
}
