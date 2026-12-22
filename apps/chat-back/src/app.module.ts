import { WidgetController } from './controllers/widget.controller.js';
import {
  MiddlewareConsumer,
  Module,
  NestModule,
  RequestMethod,
} from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ApiExceptionFilter } from './common/filters/api-exception.filter.js';
import { CoreLifecycleService } from './core-lifecycle.service.js';
import { IdentityMiddleware } from './middleware/identity.js';
import { ConversationsModule } from './services/conversations/conversations.module.js';
import { HealthModule } from './services/health/health.module.js';
import { HostModule } from './services/host/host.module.js';
import { MessagesModule } from './services/message-processing/messages.module.js';
import { SseModule } from './services/sse/sse.module.js';
import { SuggestionsModule } from './services/suggestions/suggestions.module.js';
import { KnowledgeModule } from './services/knowledge/knowledge.module.js';

@Module({
  controllers: [WidgetController],
  imports: [
    HostModule,
    HealthModule,
    ConversationsModule,
    SuggestionsModule,
    MessagesModule,
    SseModule,
    KnowledgeModule,
  ],
  providers: [
    CoreLifecycleService,
    IdentityMiddleware,
    {
      provide: APP_FILTER,
      useClass: ApiExceptionFilter,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    const identity = consumer.apply(IdentityMiddleware);
    if (process.env.HOST_ADAPTER === 'registry') {
      identity.exclude(
        ...['health', 'health/live', 'health/ready'].map((path) => ({
          path,
          method: RequestMethod.GET,
        })),
      );
    }
    identity.forRoutes('*');
  }
}
