import { registryIntegration } from './registry.js';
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
 * Implementação usada quando HOST_ADAPTER é none ou unconfigured.
 * O modo http é selecionado por createConfiguredHostIntegration.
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
  if (adapter === 'registry') {
    if (
      env.HOST_ADAPTER !== 'registry' ||
      env.HOST_CONTEXT_ENABLED !== '1' ||
      env.KNOWLEDGE_HOST_DEPLOYMENT_MODE !== 'shared' ||
      !env.OMNIA_REGISTRY_FILE
    )
      throw new Error('Invalid registry configuration');
    return registryIntegration(env);
  }
  if (adapter === 'http') {
    return createHttpHostIntegration(loadHostHttpConfig(env));
  }
  throw new Error('HOST_ADAPTER deve ser none, registry ou http.');
}
