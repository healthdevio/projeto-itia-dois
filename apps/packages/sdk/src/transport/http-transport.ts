import type { ResolvedClientConfig } from '../config/client-config.js';
import { ChatOmniaError } from '../errors/sdk-error.js';

interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export class HttpTransport {
  constructor(private readonly config: ResolvedClientConfig) {}

  async request<T>(
    path: string,
    options: {
      method?: 'GET' | 'POST';
      body?: unknown;
      signal?: AbortSignal;
    } = {},
  ): Promise<T> {
    const headers = new Headers(this.config.headers);
    if (options.body !== undefined)
      headers.set('Content-Type', 'application/json');

    let response: Response;
    try {
      response = await this.config.fetch(`${this.config.baseUrl}${path}`, {
        method: options.method ?? 'GET',
        headers,
        credentials: 'include',
        body:
          options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: options.signal,
      });
    } catch (cause) {
      const canceled =
        options.signal?.aborted ||
        (cause instanceof Error && cause.name === 'AbortError');
      throw new ChatOmniaError(
        canceled
          ? 'Requisição cancelada.'
          : 'Falha de comunicação com a API Chat Omnia.',
        {
          code: canceled ? 'CANCELED' : 'NETWORK',
          cause,
        },
      );
    }

    const requestId = response.headers.get('X-Request-Id') ?? undefined;
    let envelope: ApiEnvelope<T> | undefined;
    try {
      envelope = (await response.json()) as ApiEnvelope<T>;
    } catch (cause) {
      throw new ChatOmniaError(
        'A API retornou uma resposta que não é JSON válido.',
        {
          code: 'INVALID_RESPONSE',
          status: response.status,
          requestId,
          cause,
        },
      );
    }

    if (
      !response.ok ||
      envelope.success !== true ||
      envelope.data === undefined
    ) {
      const code =
        response.status === 401 || response.status === 403
          ? 'AUTHENTICATION'
          : response.status === 400
            ? 'VALIDATION'
            : response.status === 499
              ? 'CANCELED'
              : 'HTTP';
      throw new ChatOmniaError(
        envelope.error ?? `A API respondeu com HTTP ${response.status}.`,
        {
          code,
          status: response.status,
          requestId,
        },
      );
    }
    return envelope.data;
  }
}
