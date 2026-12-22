import { Module } from '@nestjs/common';
import { AgentConfigController } from '../../controllers/agent-config.controller.js';
import { KnowledgeDocumentsController } from '../../controllers/knowledge-documents.controller.js';
import { AgentConfigService } from './agent-config.js';
import { KnowledgeUploadService } from './knowledge-upload.service.js';

@Module({
  controllers: [KnowledgeDocumentsController, AgentConfigController],
  providers: [KnowledgeUploadService, AgentConfigService],
  exports: [AgentConfigService],
})
export class KnowledgeModule {}
