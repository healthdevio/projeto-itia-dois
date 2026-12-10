import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { Identity } from '../common/decorators/identity.decorator.js';
import { ChatRequestValidationPipe } from '../common/pipes/chat-request-validation.pipe.js';
import type { RequestIdentity } from '../middleware/identity.js';
import type { ApiResponse } from '../models/api-response.js';
import type { ValidatedChatRequest } from '../models/chat-request.js';
import type { ChatResponse } from '../models/chat-response.js';
import { MessageProcessingService } from '../services/message-processing/index.js';

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, '');
}

@Controller('api/messages')
export class MessagesController {
  constructor(
    @Inject(MessageProcessingService)
    private readonly processing: MessageProcessingService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  async create(
    @Identity() identity: RequestIdentity,
    @Body(ChatRequestValidationPipe) input: ValidatedChatRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ApiResponse<ChatResponse>> {
    response.setHeader(
      'X-Request-Id',
      sanitizeHeaderValue(input.request_id),
    );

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
      );
      return { success: true, data };
    } finally {
      response.off('close', handleClose);
    }
  }
}