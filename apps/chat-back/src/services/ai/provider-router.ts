import { AIError, isAbortError } from './error.js';
import type {
  AIProvider,
  AIProviderRequest,
  AIProviderResponse,
} from './provider.js';

export const DEFAULT_PROVIDER_COOLDOWN_MS = 60_000;
export const MAX_PROVIDER_COOLDOWN_MS = 5 * 60_000;

export interface ProviderRouterOptions {
  primary: AIProvider;
  fallbacks?: AIProvider[];
  cooldownMs?: number;
  now?: () => number;
}

interface CooldownEntry {
  untilMs: number;
}

function clampRetryAfterMs(ms: number, fallbackMs: number): number {
  const maxAllowed = Math.max(fallbackMs, MAX_PROVIDER_COOLDOWN_MS);
  return Math.min(maxAllowed, Math.max(1, Math.floor(ms)));
}

function extractRetryAfterMs(
  error: unknown,
  fallbackMs: number,
  nowMs: number,
): number {
  if (!error || typeof error !== 'object') return fallbackMs;
  const candidate = error as {
    retryAfterMs?: unknown;
    retryAfter?: unknown;
    cause?: unknown;
  };

  if (
    typeof candidate.retryAfterMs === 'number' &&
    Number.isFinite(candidate.retryAfterMs) &&
    candidate.retryAfterMs > 0
  ) {
    return clampRetryAfterMs(candidate.retryAfterMs, fallbackMs);
  }

  if (typeof candidate.retryAfter === 'string' && candidate.retryAfter.trim()) {
    const seconds = Number(candidate.retryAfter.trim());
    if (Number.isFinite(seconds) && seconds > 0) {
      return clampRetryAfterMs(seconds * 1000, fallbackMs);
    }
    const parsedDateMs = Date.parse(candidate.retryAfter.trim());
    if (!Number.isNaN(parsedDateMs) && parsedDateMs > nowMs) {
      return clampRetryAfterMs(parsedDateMs - nowMs, fallbackMs);
    }
  }

  if (candidate.cause && candidate.cause !== error) {
    return extractRetryAfterMs(candidate.cause, fallbackMs, nowMs);
  }

  return fallbackMs;
}

function isRetryableProviderError(error: unknown): boolean {
  if (isAbortError(error)) return false;
  if (error instanceof AIError) {
    return error.retryable;
  }
  return false;
}

export class ProviderRouter {
  private readonly primary: AIProvider;
  private readonly fallbacks: AIProvider[];
  private readonly cooldownMs: number;
  private readonly now: () => number;
  private readonly cooldowns = new Map<string, CooldownEntry>();

  constructor(options: ProviderRouterOptions) {
    this.primary = options.primary;
    this.cooldownMs =
      options.cooldownMs !== undefined && options.cooldownMs >= 0
        ? options.cooldownMs
        : DEFAULT_PROVIDER_COOLDOWN_MS;
    this.now = options.now ?? (() => Date.now());

    const seen = new Set<string>([this.primary.name]);
    const filteredFallbacks: AIProvider[] = [];
    for (const candidate of options.fallbacks ?? []) {
      if (!candidate || seen.has(candidate.name)) continue;
      if (this.primary.name !== 'echo' && candidate.name === 'echo') {
        continue;
      }
      seen.add(candidate.name);
      filteredFallbacks.push(candidate);
    }
    this.fallbacks = filteredFallbacks;
  }

  getPrimary(): AIProvider {
    return this.primary;
  }

  getFallbacks(): AIProvider[] {
    return [...this.fallbacks];
  }

  isInCooldown(providerName: string): boolean {
    const entry = this.cooldowns.get(providerName);
    if (!entry) return false;
    if (this.now() >= entry.untilMs) {
      this.cooldowns.delete(providerName);
      return false;
    }
    return true;
  }

  clearCooldown(providerName?: string): void {
    if (providerName) {
      this.cooldowns.delete(providerName);
      return;
    }
    this.cooldowns.clear();
  }

  private tripCooldown(providerName: string, error: unknown): void {
    if (this.cooldownMs <= 0) return;
    const currentTime = this.now();
    const durationMs = extractRetryAfterMs(error, this.cooldownMs, currentTime);
    this.cooldowns.set(providerName, {
      untilMs: currentTime + durationMs,
    });
  }

  private buildCandidateOrder(): AIProvider[] {
    const all = [this.primary, ...this.fallbacks];
    const available = all.filter(
      (provider) => !this.isInCooldown(provider.name),
    );
    if (available.length > 0) {
      return available;
    }
    return [this.primary];
  }

  async respond(request: AIProviderRequest): Promise<AIProviderResponse> {
    if (request.signal?.aborted) {
      throw new AIError('Operação cancelada pelo cliente', undefined, {
        code: 'abort',
        retryable: false,
      });
    }

    const candidates = this.buildCandidateOrder();
    let lastError: unknown;

    for (let index = 0; index < candidates.length; index += 1) {
      const provider = candidates[index];
      const hasNextProvider = index < candidates.length - 1;
      let deltaDelivered = false;

      const wrappedOnDelta = request.onDelta
        ? async (delta: string): Promise<void> => {
            deltaDelivered = true;
            await request.onDelta?.(delta);
          }
        : undefined;

      try {
        return await provider.respond({
          ...request,
          onDelta: wrappedOnDelta,
        });
      } catch (error) {
        lastError = error;

        if (isAbortError(error) || request.signal?.aborted) {
          throw error;
        }

        if (deltaDelivered) {
          throw error;
        }

        if (!isRetryableProviderError(error)) {
          throw error;
        }

        this.tripCooldown(provider.name, error);

        if (!hasNextProvider) {
          throw error;
        }
      }
    }

    throw lastError;
  }
}
