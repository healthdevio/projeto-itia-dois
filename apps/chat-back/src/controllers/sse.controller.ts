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
import type { Request, Response } from 'express';
import { Identity } from '../common/decorators/identity.decorator.js';
import { ChatRequestValidationPipe } from '../common/pipes/chat-request-validation.pipe.js';
import type { RequestIdentity } from '../middleware/identity.js';
import type { ApiResponse } from '../models/api-response.js';
import type { ValidatedChatRequest } from '../models/chat-request.js';
import type { ChatResponse } from '../models/chat-response.js';
import { SseResponseChannel } from '../services/sse/channel.js';
import { SseService } from '../services/sse/sse.service.js';
import { sanitizeForLog } from '../utils/sanitize-for-log.js';

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, '').slice(0, 128);
}

@Controller('api/chat/stream')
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
    );
    this.logger.debug(
      JSON.stringify({
        event: 'sse.connection_close_requested',
        userId: sanitizeForLog(identity.userId),
        connectionId: sanitizeForLog(connectionId),
        requestId: rawRequestId
          ? sanitizeForLog(sanitizeHeaderValue(rawRequestId))
          : undefined,
      }),
    );
    this.sseService.closeConnection(connectionId);

    return {
      success: true,
      data: { connectionId },
    };
  }

  @Post(':connectionId/message')
  @HttpCode(HttpStatus.ACCEPTED)
  sendMessage(
    @Identity() identity: RequestIdentity,
    @Param('connectionId') connectionId: string,
    @Body(ChatRequestValidationPipe) chatRequest: ValidatedChatRequest,
    @Res({ passthrough: true }) response: Response,
  ): ApiResponse<{ connectionId: string; request_id: string }> {
    const { userId, tenantId } = identity;

    this.sseService.requireConnectionAccess(connectionId, userId, tenantId);
    response.setHeader(
      'X-Request-Id',
      sanitizeHeaderValue(chatRequest.request_id),
    );

    this.logger.log(
      JSON.stringify({
        event: 'sse.message_received',
        userId: sanitizeForLog(userId),
        connectionId: sanitizeForLog(connectionId),
        requestId: sanitizeForLog(chatRequest.request_id),
        messageId: sanitizeForLog(chatRequest.message_id),
      }),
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

    return {
      success: true,
      data: { connectionId, request_id: chatRequest.request_id },
    };
  }
}
