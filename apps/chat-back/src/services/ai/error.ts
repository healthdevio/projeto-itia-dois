export interface AIErrorOptions {
  retryable?: boolean;
  code?: string;
  cause?: unknown;
  retryAfter?: string;
  retryAfterMs?: number;
}

export function isRetryableHttpStatus(status: number | undefined): boolean {
  if (status === undefined) return false;
  return status === 402 || status === 429 || (status >= 500 && status <= 599);
}

export class AIError extends Error {
  readonly retryable: boolean;
  readonly code?: string;
  readonly retryAfter?: string;
  readonly retryAfterMs?: number;

  constructor(
    message: string,
    readonly status?: number,
    options?: AIErrorOptions,
  ) {
    super(
      message,
      options?.cause !== undefined ? { cause: options.cause } : undefined,
    );
    this.name = 'AIError';
    this.code = options?.code;
    this.retryAfter = options?.retryAfter;
    this.retryAfterMs = options?.retryAfterMs;

    if (this.code === 'abort') {
      this.name = 'AbortError';
      this.retryable = false;
      return;
    }

    this.retryable = options?.retryable ?? isRetryableHttpStatus(status);
  }
}

export function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { name?: unknown; code?: unknown };
  return candidate.name === 'AbortError' || candidate.code === 'abort';
}
