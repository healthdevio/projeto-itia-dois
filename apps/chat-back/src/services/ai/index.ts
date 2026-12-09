import type { ChatConfig } from '../../models/chat-config.js';
import type { Message } from '../../models/message.js';
import type { Suggestion } from '../../models/suggestion.js';
import {
  AI_PROVIDER_NAMES,
  createProvider,
  type AIProvider,
  type AIProviderName,
} from './provider.js';
import { ProviderRouter } from './provider-router.js';
import type { AIContext } from './context.js';

export { AIError } from './error.js';
export {
  buildContext,
  DEFAULT_CONTEXT_WINDOW,
  withHostContext,
  type AIContext,
  type RelevantMemory,
} from './context.js';
export {
  recuperarMemoriaRelevante,
  injetarMemoriasNoContexto,
  renderizarMemoriasContexto,
  avaliarEAtualizarMemoria,
} from './memory.js';
export {
  AI_PROVIDER_NAMES,
  createProvider,
  type AIProvider,
  type AIProviderName,
  type AIProviderRequest,
  type AIProviderResponse,
  type ChatMessage,
} from './provider.js';
export {
  ProviderRouter,
  DEFAULT_PROVIDER_COOLDOWN_MS,
  MAX_PROVIDER_COOLDOWN_MS,
  type ProviderRouterOptions,
} from './provider-router.js';
export {
  registerPrompt,
  registeredTenants,
  resolvePrompt,
  unregisterPrompt,
} from './prompts.js';

export interface AIRequest {
  message: Message;
  context: AIContext;
  config: ChatConfig;
  tenant?: string;
  onDelta?: (delta: string) => void | Promise<void>;
  signal?: AbortSignal;
}

export interface AIResponse {
  response: string;
  suggestions: Suggestion[] | null;
}

export function parseFallbackProviderNames(
  rawFallbacks: string | undefined,
  primaryName: string,
): AIProviderName[] {
  if (!rawFallbacks || !rawFallbacks.trim()) {
    return [];
  }

  const validNames = new Set<string>(AI_PROVIDER_NAMES);
  const seen = new Set<string>([primaryName]);
  const result: AIProviderName[] = [];

  for (const token of rawFallbacks.split(',')) {
    const name = token.trim();
    if (!name) continue;

    if (!validNames.has(name)) {
      throw new Error(
        `AI_PROVIDER_FALLBACKS contém provedor desconhecido "${name}". Válidos: ${AI_PROVIDER_NAMES.join(', ')}`,
      );
    }

    if (seen.has(name)) continue;
    if (primaryName !== 'echo' && name === 'echo') continue;

    seen.add(name);
    result.push(name as AIProviderName);
  }

  return result;
}

export async function resolveConfiguredProvider(
  env: NodeJS.ProcessEnv = process.env,
): Promise<AIProvider> {
  const primary = await createProvider(env);
  const fallbackNames = parseFallbackProviderNames(
    env.AI_PROVIDER_FALLBACKS,
    primary.name,
  );

  if (fallbackNames.length === 0) {
    return primary;
  }

  const fallbacks: AIProvider[] = [];
  for (const fallbackName of fallbackNames) {
    const fallbackProvider = await createProvider({
      ...env,
      AI_PROVIDER: fallbackName,
    });
    fallbacks.push(fallbackProvider);
  }

  const router = new ProviderRouter({
    primary,
    fallbacks,
  });

  return {
    name: primary.name,
    describe: () => {
      const fallbackLabels = router.getFallbacks().map((p) => p.name);
      return fallbackLabels.length > 0
        ? `${primary.describe()} (fallbacks: ${fallbackLabels.join(' -> ')})`
        : primary.describe();
    },
    respond: (request) => router.respond(request),
  };
}

let providerPromise: Promise<AIProvider> | undefined;

export function getProvider(
  env: NodeJS.ProcessEnv = process.env,
): Promise<AIProvider> {
  if (!providerPromise) {
    providerPromise = resolveConfiguredProvider(env).catch((error) => {
      providerPromise = undefined;
      throw error;
    });
  }
  return providerPromise;
}

export async function sendToAI(
  request: AIRequest,
  provider?: AIProvider,
): Promise<AIResponse> {
  const active = provider ?? (await getProvider());
  return active.respond({
    message: request.message.message,
    context: request.context,
    config: request.config,
    tenant: request.tenant,
    onDelta: request.onDelta,
    signal: request.signal,
  });
}
