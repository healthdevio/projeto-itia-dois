import { Module } from '@nestjs/common';
import { SseController } from '../../controllers/sse.controller.js';
import { MessagesModule } from '../message-processing/messages.module.js';
import { SseEventValidatorService } from '../sse-event-validator.service.js';
import { SseBroadcaster } from './broadcaster.js';
import { SseService } from './sse.service.js';

@Module({
  imports: [MessagesModule],
  controllers: [SseController],
  providers: [SseBroadcaster, SseEventValidatorService, SseService],
  exports: [SseBroadcaster, SseService],
})
export class SseModule {}
