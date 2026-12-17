import type { AIProvider } from '../provider.js';
import { createOpenAICompatibleProvider } from './openai-compatible.js';

const DEFAULT_BASE_URL = 'https://integrate.api.nvidia.com/v1';
const DEFAULT_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';

export function createNvidiaProvider(
  env: NodeJS.ProcessEnv = process.env,
): AIProvider {
  return createOpenAICompatibleProvider(env, {
    providerName: 'nvidia',
    displayName: 'Nvidia',
    envPrefix: 'NVIDIA',
    defaultBaseUrl: DEFAULT_BASE_URL,
    defaultModel: DEFAULT_MODEL,
    reasoningTransport: 'nvidia-chat-template',
  });
}
