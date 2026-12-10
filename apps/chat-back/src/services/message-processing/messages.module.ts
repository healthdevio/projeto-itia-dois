import { Module } from '@nestjs/common';
import { MessagesController } from '../../controllers/messages.controller.js';
import { HostModule } from '../host/host.module.js';
import { MessageProcessingService } from './message-processing.service.js';

@Module({
  imports: [HostModule],
  controllers: [MessagesController],
  providers: [MessageProcessingService],
  exports: [MessageProcessingService],
})
export class MessagesModule {}
