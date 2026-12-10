import { Injectable, Logger } from '@nestjs/common';
import type {
  Conversation,
  ConversationView,
} from '../../models/conversation.js';
import {
  getConversationView,
  getOrCreateActiveConversation,
  rotateConversation,
} from '../../repositories/conversation-repository.js';
import { sanitizeForLog } from '../../utils/sanitize-for-log.js';

@Injectable()
export class ConversationsService {
  private readonly logger = new Logger(ConversationsService.name);

  getCurrentView(userId: string): Promise<ConversationView> {
    return getConversationView(userId);
  }

  getActive(userId: string): Promise<Conversation> {
    return getOrCreateActiveConversation(userId);
  }

  async rotate(userId: string): Promise<Conversation> {
    const conversation = await rotateConversation(userId);
    this.logger.log(
      JSON.stringify({
        event: 'conversation.rotated',
        userId: sanitizeForLog(userId),
        conversationId: sanitizeForLog(conversation.id),
      }),
    );
    return conversation;
  }
}
