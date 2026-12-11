import { AIError } from '../../error.js';
import { getStreamIdleTimeoutMs } from '../../limits.js';

const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
const DEFAULT_MAX_TOKENS = 1024;
const DEFAULT_TIMEOUT_MS = 300_000;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 600_000;

export const SUGGESTIONS_MAX_TOKENS = 300;

export interface OpenAICompatibleOptions {
  providerName?: string;
  displayName?: string;
  envPrefix?: string;
  defaultBaseUrl?: string;
  defaultModel?: string;
}

export interface OpenAICompatibleConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  maxTokens: number;
  timeoutMs: number;
  streamIdleTimeoutMs: number;
  noSuggestions: boolean;
  ignoreConfig: boolean;
  apiKeyEnvName: string;
}

function parsePositiveInt(
  raw: string | undefined,
  fallback: number,
  name: string,
): number {
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new AIError(`${name} deve ser um inteiro positivo, recebido: ${raw}`);
  }
  return parsed;
}

export function loadOpenAICompatibleConfig(
  env: NodeJS.ProcessEnv,
  options: OpenAICompatibleOptions,
): OpenAICompatibleConfig {
  const prefix = (options.envPrefix ?? 'OPENAI').trim();
  const apiKeyEnvName = `${prefix}_API_KEY`;
  const baseUrlEnvName = `${prefix}_BASE_URL`;
  const modelEnvName = `${prefix}_MODEL`;
  const maxTokensEnvName = `${prefix}_MAX_TOKENS`;
  const timeoutEnvName = `${prefix}_TIMEOUT_MS`;

  const apiKey = (env[apiKeyEnvName] ?? '').trim();
  const baseUrl = (
    env[baseUrlEnvName] ||
    options.defaultBaseUrl ||
    DEFAULT_OPENAI_BASE_URL
  ).replace(/\/+$/, '');
  const model = (
    env[modelEnvName] ||
    options.defaultModel ||
    DEFAULT_OPENAI_MODEL
  ).trim();
  const maxTokens = parsePositiveInt(
    env[maxTokensEnvName],
    DEFAULT_MAX_TOKENS,
    maxTokensEnvName,
  );
  const timeoutMs = parsePositiveInt(
    env[timeoutEnvName],
    DEFAULT_TIMEOUT_MS,
    timeoutEnvName,
  );

  if (timeoutMs < MIN_TIMEOUT_MS || timeoutMs > MAX_TIMEOUT_MS) {
    throw new AIError(
      `${timeoutEnvName} fora do intervalo permitido (${MIN_TIMEOUT_MS}..${MAX_TIMEOUT_MS}ms): ${timeoutMs}`,
    );
  }

  const noSuggestions =
    env.AI_NO_SUGGESTIONS === '1' ||
    env.AI_NO_SUGGESTIONS?.toLowerCase() === 'true';

  const ignoreConfig =
    env.AI_IGNORE_CONFIG === '1' ||
    env.AI_IGNORE_CONFIG?.toLowerCase() === 'true';

  return {
    apiKey,
    baseUrl,
    model,
    maxTokens,
    timeoutMs,
    streamIdleTimeoutMs: getStreamIdleTimeoutMs(env),
    noSuggestions,
    ignoreConfig,
    apiKeyEnvName,
  };
}
