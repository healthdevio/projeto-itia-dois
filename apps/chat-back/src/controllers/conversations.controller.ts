import { Controller, Get, Inject, Post } from '@nestjs/common';
import { Identity } from '../common/decorators/identity.decorator.js';
import type { RequestIdentity } from '../middleware/identity.js';
import type { ApiResponse } from '../models/api-response.js';
import type { Conversation, ConversationView } from '../models/conversation.js';
import { ConversationsService } from '../services/conversations/conversations.service.js';

@Controller('api/conversations')
export class ConversationsController {
  constructor(
    @Inject(ConversationsService)
    private readonly conversationsService: ConversationsService,
  ) {}

  @Get('current')
  async current(
    @Identity() identity: RequestIdentity,
  ): Promise<ApiResponse<ConversationView>> {
    const view = await this.conversationsService.getCurrentView(
      identity.userId,
    );
    return { success: true, data: view };
  }

  @Get('active')
  async active(
    @Identity() identity: RequestIdentity,
  ): Promise<ApiResponse<Conversation>> {
    const conversation = await this.conversationsService.getActive(
      identity.userId,
    );
    return { success: true, data: conversation };
  }

  @Post('rotate')
  async rotate(
    @Identity() identity: RequestIdentity,
  ): Promise<ApiResponse<Conversation>> {
    const conversation = await this.conversationsService.rotate(
      identity.userId,
    );
    return { success: true, data: conversation };
  }
}
