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

export interface RestChatDataSourceOptions {
  baseUrl: string;
  getToken: () => string | null | Promise<string | null>;
}

export class RestApiError extends Error {
  readonly status: number;
  readonly requestId: string | null;

  constructor(
    message: string,
    status: number,
    requestId: string | null = null,
  ) {
    super(message);
    this.name = 'RestApiError';
    this.status = status;
    this.requestId = requestId;
  }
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

  async function requestJson<T>(
    path: string,
    init: {
      method: 'GET' | 'POST' | 'DELETE';
      body?: unknown;
      signal?: AbortSignal;
    },
  ): Promise<T> {
    const token = await options.getToken();
    const headers: Record<string, string> = {};

    if (token && token.trim().length > 0) {
      headers.Authorization = `Bearer ${token.trim()}`;
    }

    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const response = await fetch(`${baseUrl}${path}`, {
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
    async getSuggestions(): Promise<Suggestion[]> {
      const data = await requestJson<SuggestionsData>('/api/suggestions', {
        method: 'GET',
      });
      return data.suggestions;
    },

    async getHistory(): Promise<Conversation[]> {
      const view = await requestJson<ConversationView>(
        '/api/conversations/current',
        {
          method: 'GET',
        },
      );
      return view.history;
    },

    async getCurrentConversation(): Promise<ConversationView> {
      return requestJson<ConversationView>('/api/conversations/current', {
        method: 'GET',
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
  };
}
