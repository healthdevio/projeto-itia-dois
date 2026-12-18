import {
  HostIntegrationError,
  type HostConversationContext,
  type HostIntegration,
  type HostToolOutput,
} from '../../models/host-integration.js';
import {
  createHttpHostIntegration,
  loadHostHttpConfig,
} from './host-http-adapter.js';

/**
 * Implementação padrão da porta `HostIntegration` enquanto o Host real e o
 * transporte não forem escolhidos (Task 01 em aberto).
 *
 * Ela nunca devolve contexto vazio: rejeita com `host_unavailable`, para que
 * uma integração habilitada sem adaptador falhe de forma explícita.
 */
export function createUnconfiguredHostIntegration(): HostIntegration {
  const unavailable = (operation: string): HostIntegrationError =>
    new HostIntegrationError(
      'host_unavailable',
      `Integração com o Host não configurada para ${operation}.`,
    );

  return {
    async loadConversationContext(): Promise<HostConversationContext> {
      throw unavailable('carregar contexto');
    },
    async executeTool(): Promise<HostToolOutput> {
      throw unavailable('executar ferramenta');
    },
  };
}

/** Seleciona um adaptador somente quando seu modo foi configurado. */
export function createConfiguredHostIntegration(
  env: NodeJS.ProcessEnv = process.env,
): HostIntegration {
  const adapter = env.HOST_ADAPTER?.trim().toLocaleLowerCase() || 'none';
  if (adapter === 'none' || adapter === 'unconfigured') {
    return createUnconfiguredHostIntegration();
  }
  if (adapter === 'http') {
    return createHttpHostIntegration(loadHostHttpConfig(env));
  }
  throw new Error('HOST_ADAPTER deve ser none ou http.');
}
