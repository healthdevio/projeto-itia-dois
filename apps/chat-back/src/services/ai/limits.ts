import { AIError } from './error.js';

export const DEFAULT_MAX_RESPONSE_CHARS = 1_000_000;
export const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 30_000;

function parsePositiveInteger(
  value: string | undefined,
  fallback: number,
  variable: string,
): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new AIError(`${variable} deve ser um inteiro positivo`, undefined, {
      code: 'invalid_configuration',
    });
  }
  return parsed;
}

export function getMaxResponseChars(
  env: NodeJS.ProcessEnv = process.env,
): number {
  return parsePositiveInteger(
    env.AI_MAX_RESPONSE_CHARS,
    DEFAULT_MAX_RESPONSE_CHARS,
    'AI_MAX_RESPONSE_CHARS',
  );
}

export function getStreamIdleTimeoutMs(
  env: NodeJS.ProcessEnv = process.env,
): number {
  return parsePositiveInteger(
    env.AI_STREAM_IDLE_TIMEOUT_MS,
    DEFAULT_STREAM_IDLE_TIMEOUT_MS,
    'AI_STREAM_IDLE_TIMEOUT_MS',
  );
}
