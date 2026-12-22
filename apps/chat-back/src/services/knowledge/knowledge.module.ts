import { Module } from '@nestjs/common';
import { KnowledgeDocumentsController } from '../../controllers/knowledge-documents.controller.js';
import { KnowledgeUploadService } from './knowledge-upload.service.js';

@Module({
  controllers: [KnowledgeDocumentsController],
  providers: [KnowledgeUploadService],
})
export class KnowledgeModule {}
