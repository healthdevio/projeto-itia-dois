import { AIError } from '../../error.js';

export function combineAbortSignals(
  timeoutMs: number,
  signal?: AbortSignal,
): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeoutSignal;
  if (signal.aborted) return signal;
  return AbortSignal.any([timeoutSignal, signal]);
}

export function isCallerAbort(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (!(error instanceof Error)) return false;
  return (
    error.name === 'AbortError' ||
    (error as { code?: unknown }).code === 'abort'
  );
}

export function createAbortError(cause?: unknown): AIError {
  return new AIError('Operação cancelada pelo cliente', undefined, {
    code: 'abort',
    retryable: false,
    cause,
  });
}

export function classifyFetchFailure(
  displayName: string,
  error: unknown,
  timeoutMs: number,
  signal?: AbortSignal,
): AIError {
  if (isCallerAbort(error, signal)) {
    return createAbortError(error);
  }
  const isTimeout = error instanceof Error && error.name === 'TimeoutError';
  const reason = isTimeout
    ? `tempo esgotado após ${timeoutMs}ms`
    : error instanceof Error
      ? error.message
      : 'erro desconhecido';

  return new AIError(
    `Falha ao chamar o provedor ${displayName}: ${reason}`,
    undefined,
    {
      retryable: true,
      code: isTimeout ? 'timeout' : 'network',
      cause: error,
    },
  );
}

export async function buildHttpError(
  displayName: string,
  response: Response,
): Promise<AIError> {
  const errorBody = await response.text().catch(() => '');
  const detail = errorBody.trim().slice(0, 300);
  const retryAfter = response.headers.get('retry-after')?.trim() || undefined;
  return new AIError(
    `${displayName} respondeu HTTP ${response.status}${detail ? `: ${detail}` : ''}`,
    response.status,
    retryAfter ? { retryAfter } : undefined,
  );
}
