import {
  readPublicAgentConfig,
  type PublicAgentConfig,
} from '../../packages/sdk/src/agent-config.ts';
import { widgetRequest, widgetScope } from './embed/credential.ts';

export const DEFAULT_PUBLIC_AGENT_CONFIG: PublicAgentConfig =
  readPublicAgentConfig(null);

export function readWidgetSessionConfig(payload: unknown): PublicAgentConfig {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return DEFAULT_PUBLIC_AGENT_CONFIG;
  }
  return readPublicAgentConfig((payload as { config?: unknown }).config);
}

export function hasAuthenticatedWidgetScope(): boolean {
  try {
    return Boolean(widgetScope());
  } catch {
    return false;
  }
}

/**
 * Busca a configuração pública allowlisted do agente autenticado. Falhas são
 * silenciosas para preservar o widget com os padrões anteriores; nenhum campo
 * privado é lido ou renderizado no cliente.
 */
export async function loadWidgetPublicConfig(
  send: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<PublicAgentConfig> {
  if (!hasAuthenticatedWidgetScope()) return DEFAULT_PUBLIC_AGENT_CONFIG;
  try {
    const response = await widgetRequest(
      '/api/widget/session',
      { method: 'GET', signal },
      send,
    );
    if (!response.ok) return DEFAULT_PUBLIC_AGENT_CONFIG;
    return readWidgetSessionConfig(await response.json());
  } catch {
    return DEFAULT_PUBLIC_AGENT_CONFIG;
  }
}
