import { Module } from '@nestjs/common';
import { HostContextService } from './host-context.service.js';
import {
  loadHostContextLimits,
  loadHostContextTimeoutMs,
} from './host-context.config.js';
import {
  loadHostExecutionLimits,
  loadHostExecutionTimeoutMs,
} from './host-execution.config.js';
import { createConfiguredHostIntegration } from './host-integration.provider.js';
import { HostToolCatalogService } from './host-tool-catalog.service.js';
import { HostToolExecutionService } from './host-tool-execution.service.js';
import {
  HOST_CONTEXT_LIMITS,
  HOST_CONTEXT_TIMEOUT_MS,
  HOST_EXECUTION_LIMITS,
  HOST_EXECUTION_TIMEOUT_MS,
  HOST_INTEGRATION,
} from './host.tokens.js';

/**
 * Módulo da integração com o Host.
 *
 * HOST_ADAPTER seleciona o transporte HTTP ou a implementação sem
 * configuração, que recusa chamadas com host_unavailable.
 */
@Module({
  providers: [
    HostContextService,
    HostToolCatalogService,
    HostToolExecutionService,
    {
      provide: HOST_INTEGRATION,
      useFactory: createConfiguredHostIntegration,
    },
    {
      provide: HOST_CONTEXT_LIMITS,
      useFactory: () => loadHostContextLimits(),
    },
    {
      provide: HOST_CONTEXT_TIMEOUT_MS,
      useFactory: () => loadHostContextTimeoutMs(),
    },
    {
      provide: HOST_EXECUTION_LIMITS,
      useFactory: () => loadHostExecutionLimits(),
    },
    {
      provide: HOST_EXECUTION_TIMEOUT_MS,
      useFactory: () => loadHostExecutionTimeoutMs(),
    },
  ],
  exports: [
    HostContextService,
    HostToolCatalogService,
    HostToolExecutionService,
  ],
})
export class HostModule {}
