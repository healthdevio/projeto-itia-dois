import { useEffect, useState } from 'react';

import {
  DEFAULT_PUBLIC_AGENT_CONFIG,
  loadWidgetPublicConfig,
} from '../agentConfig';
import type { PublicAgentConfig } from '../../../packages/sdk/src/agent-config';

/**
 * Configuração pública do agente usada pelo widget. Quando o bootstrap já
 * validou a sessão e extraiu a configuração allowlisted, evita uma segunda
 * chamada; caso contrário, busca com a credencial do embed.
 */
export function usePublicAgentConfig(
  initialConfig?: PublicAgentConfig,
): PublicAgentConfig {
  const [loadedConfig, setLoadedConfig] = useState<PublicAgentConfig>();

  useEffect(() => {
    if (initialConfig) return;
    let active = true;
    const controller = new AbortController();
    void loadWidgetPublicConfig(fetch, controller.signal).then((loaded) => {
      if (active) setLoadedConfig(loaded);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [initialConfig]);

  return initialConfig ?? loadedConfig ?? DEFAULT_PUBLIC_AGENT_CONFIG;
}
