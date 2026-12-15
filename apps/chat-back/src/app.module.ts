import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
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

@Module({
  imports: [
    HostModule,
    HealthModule,
    ConversationsModule,
    SuggestionsModule,
    MessagesModule,
    SseModule,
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
    consumer.apply(IdentityMiddleware).forRoutes('*');
  }
}
