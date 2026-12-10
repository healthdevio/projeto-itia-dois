import type { ChatDataSource } from '../ChatDataSource';
import type {
  ApiResponse,
  ChatRequest,
  ChatResponse,
  Conversation,
  ConversationView,
  Suggestion,
  SuggestionsData,
} from '../../types/chat-contracts';
import { RestApiError } from './restApiErrors.ts';
import {
  createSseDiagnosticReporter,
  type SseDiagnostic,
} from './sseDiagnostics.ts';
import { createSseMessageTransport } from './sseMessageTransport.ts';

export { RestApiError, SseProtocolError } from './restApiErrors.ts';
export type { SseDiagnostic, SseDiagnosticName } from './sseDiagnostics.ts';

export interface RestChatDataSourceOptions {
  baseUrl: string;
  fetcher?: typeof fetch;
  timeoutMs?: number;
  onSseDiagnostic?: (event: SseDiagnostic) => void;
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

async function safeReadJson<T>(
  response: Response,
): Promise<ApiResponse<T> | null> {
  try {
    return (await response.json()) as ApiResponse<T>;
  } catch {
    return null;
  }
}

export function createRestChatDataSource(
  options: RestChatDataSourceOptions,
): ChatDataSource {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const fetcher = options.fetcher ?? fetch;
  const timeoutMs = Math.max(1, options.timeoutMs ?? 30_000);
  const { diagnose, errorName } = createSseDiagnosticReporter(
    options.onSseDiagnostic,
  );

  async function requestWithTimeout(
    url: string,
    init: RequestInit,
    timeout = timeoutMs,
  ): Promise<Response> {
    const timeoutController = new AbortController();
    const timer = setTimeout(
      () =>
        timeoutController.abort(
          new DOMException('Tempo de requisição excedido.', 'TimeoutError'),
        ),
      timeout,
    );
    const signal = init.signal
      ? AbortSignal.any([init.signal, timeoutController.signal])
      : timeoutController.signal;

    try {
      return await fetcher(url, { ...init, signal });
    } catch (cause) {
      if (timeoutController.signal.aborted && !init.signal?.aborted) {
        throw new RestApiError(
          'A requisição excedeu o tempo limite.',
          408,
          null,
          'timeout',
          cause,
        );
      }
      if (init.signal?.aborted) throw cause;
      throw new RestApiError(
        'Falha de comunicação com o servidor.',
        0,
        null,
        'network',
        cause,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async function requestJson<T>(
    path: string,
    init: {
      method: 'GET' | 'POST' | 'DELETE';
      body?: unknown;
      signal?: AbortSignal;
    },
  ): Promise<T> {
    const headers: Record<string, string> = {};

    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const response = await requestWithTimeout(`${baseUrl}${path}`, {
      method: init.method,
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: init.signal,
    });

    const requestId = response.headers.get('X-Request-Id');
    const envelope = await safeReadJson<T>(response);

    if (
      !response.ok ||
      !envelope ||
      !envelope.success ||
      envelope.data === undefined
    ) {
      const errorMessage =
        envelope?.error ??
        `Erro ao comunicar com o servidor (HTTP ${response.status})`;
      throw new RestApiError(errorMessage, response.status, requestId);
    }

    return envelope.data;
  }

  return {
    async getSuggestions(signal?: AbortSignal): Promise<Suggestion[]> {
      const data = await requestJson<SuggestionsData>('/api/suggestions', {
        method: 'GET',
        signal,
      });
      return data.suggestions;
    },

    async addSuggestions(suggestions: Suggestion[]): Promise<Suggestion[]> {
      const data = await requestJson<SuggestionsData>('/api/suggestions', {
        method: 'POST',
        body: suggestions,
      });
      return data.suggestions;
    },

    async clearSuggestions(): Promise<number> {
      const data = await requestJson<{ deleted: number }>('/api/suggestions', {
        method: 'DELETE',
      });
      return data.deleted;
    },

    async getHistory(signal?: AbortSignal): Promise<Conversation[]> {
      const view = await requestJson<ConversationView>(
        '/api/conversations/current',
        {
          method: 'GET',
          signal,
        },
      );
      return view.history;
    },

    async getCurrentConversation(
      signal?: AbortSignal,
    ): Promise<ConversationView> {
      return requestJson<ConversationView>('/api/conversations/current', {
        method: 'GET',
        signal,
      });
    },

    async startNewConversation(): Promise<Conversation> {
      return requestJson<Conversation>('/api/conversations/rotate', {
        method: 'POST',
      });
    },

    async sendMessage(
      request: ChatRequest,
      signal?: AbortSignal,
    ): Promise<ChatResponse> {
      return requestJson<ChatResponse>('/api/messages', {
        method: 'POST',
        body: request,
        signal,
      });
    },

    sendMessageStreaming: createSseMessageTransport({
      baseUrl,
      fetcher,
      timeoutMs,
      requestWithTimeout,
      diagnose,
      errorName,
    }),
  };
}
