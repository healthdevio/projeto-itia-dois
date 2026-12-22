import {
  widgetScope,
  widgetRequest,
  reportWidget,
  parentOrigin,
  requestCredential,
} from '../../embed/credential.ts';
import type { ChatDataSource } from '../ChatDataSource';
import { parseSseStream } from '../sse/sse-parser.ts';
import type {
  ApiResponse,
  ChatRequest,
  ChatResponse,
  Conversation,
  ConversationView,
  SseMessageEvent,
  Suggestion,
  SuggestionsData,
} from '../../types/chat-contracts';

export interface RestChatDataSourceOptions {
  baseUrl: string;
  fetcher?: typeof fetch;
  timeoutMs?: number;
}

export type RestApiErrorCode = 'http' | 'network' | 'timeout';

export class RestApiError extends Error {
  readonly status: number;
  readonly requestId: string | null;
  readonly code: RestApiErrorCode;

  constructor(
    message: string,
    status: number,
    requestId: string | null = null,
    code: RestApiErrorCode = 'http',
    cause?: unknown,
  ) {
    super(message, { cause });
    this.name = 'RestApiError';
    this.status = status;
    this.requestId = requestId;
    this.code = code;
  }
}

export class SseProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SseProtocolError';
  }
}

class SseMessageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SseMessageError';
  }
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new SseProtocolError(`Evento SSE inválido: ${field}`);
  }
  return value;
}

function validateConfig(value: unknown): ChatResponse['config'] {
  if (!isRecord(value)) throw new SseProtocolError('Configuração SSE inválida');
  if (
    (value.language !== 'pt-BR' && value.language !== 'en-US') ||
    !['formal', 'neutral', 'informal'].includes(String(value.tone)) ||
    !['short', 'standard', 'detailed'].includes(String(value.response_length))
  ) {
    throw new SseProtocolError('Configuração SSE inválida');
  }
  return {
    language: value.language as ChatResponse['config']['language'],
    tone: value.tone as ChatResponse['config']['tone'],
    response_length:
      value.response_length as ChatResponse['config']['response_length'],
  };
}

function validateSuggestions(value: unknown): Suggestion[] {
  if (!Array.isArray(value))
    throw new SseProtocolError('Sugestões SSE inválidas');
  return value.map((suggestion) => {
    if (!isRecord(suggestion))
      throw new SseProtocolError('Sugestão SSE inválida');
    return {
      suggestion_id: requiredString(suggestion.suggestion_id, 'suggestion_id'),
      text: requiredString(suggestion.text, 'suggestion.text'),
    };
  });
}

function decodeMessageEvent(
  eventName: string,
  rawData: string,
  request: ChatRequest,
  conversationId: string | undefined,
  started: boolean,
): SseMessageEvent | null {
  if (
    eventName !== 'message.started' &&
    eventName !== 'message.delta' &&
    eventName !== 'message.completed' &&
    eventName !== 'message.error'
  ) {
    return null;
  }

  let value: unknown;
  try {
    value = JSON.parse(rawData) as unknown;
  } catch {
    throw new SseProtocolError('Dados JSON inválidos em evento SSE');
  }
  if (!isRecord(value)) throw new SseProtocolError('Payload SSE inválido');

  const requestId = requiredString(value.request_id, 'request_id');
  const eventConversationId = requiredString(
    value.conversation_id,
    'conversation_id',
  );
  const messageId = requiredString(value.message_id, 'message_id');
  if (requestId !== request.request_id || messageId !== request.message_id) {
    throw new SseProtocolError('Correlação SSE incompatível com a solicitação');
  }
  if (conversationId && eventConversationId !== conversationId) {
    throw new SseProtocolError('conversation_id divergente no fluxo SSE');
  }

  if (eventName === 'message.started') {
    if (started || value.state !== 'streaming') {
      throw new SseProtocolError('Transição de início SSE inválida');
    }
    return {
      event: eventName,
      data: {
        request_id: requestId,
        conversation_id: eventConversationId,
        message_id: messageId,
        state: 'streaming',
      },
    };
  }

  if (!started || !conversationId) {
    throw new SseProtocolError('Evento SSE recebido antes do início');
  }
  if (eventName === 'message.delta') {
    if (typeof value.delta !== 'string')
      throw new SseProtocolError('delta SSE inválido');
    return {
      event: eventName,
      data: {
        request_id: requestId,
        conversation_id: eventConversationId,
        message_id: messageId,
        delta: value.delta,
      },
    };
  }
  if (eventName === 'message.completed') {
    if (value.state !== 'success')
      throw new SseProtocolError('Conclusão SSE inválida');
    return {
      event: eventName,
      data: {
        request_id: requestId,
        conversation_id: eventConversationId,
        message_id: messageId,
        state: 'success',
        suggestions: validateSuggestions(value.suggestions),
        config: validateConfig(value.config),
      },
    };
  }
  if (value.state !== 'error')
    throw new SseProtocolError('Evento de erro SSE inválido');
  return {
    event: eventName,
    data: {
      request_id: requestId,
      conversation_id: eventConversationId,
      message_id: messageId,
      state: 'error',
      error: requiredString(value.error, 'error'),
    },
  };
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
  const send = options.fetcher ?? fetch;
  const location = typeof window === 'undefined' ? undefined : window.location;
  const token =
    location && new URLSearchParams(location.search).get('embed') === '1'
      ? new URLSearchParams(location.hash.slice(1)).get('omniaTenant')
      : null;
  const fetcher: typeof fetch = async (url, init) => {
    if (widgetScope()) {
      const response = await widgetRequest(url, init, send);
      if (!String(url).includes('/chat/stream'))
        reportWidget('rest', response.ok ? 'ok' : 'error');
      return response;
    }
    const origin = parentOrigin();
    const current = origin
      ? await requestCredential(origin, init?.signal)
      : token;
    if (!current) return send(url, init);
    const headers = new Headers(init?.headers);
    headers.set('X-Omnia-Tenant-Token', current);
    return send(url, { ...init, headers });
  };
  const timeoutMs = Math.max(1, options.timeoutMs ?? 30_000);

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
      return await fetcher(url, {
        credentials: 'include',
        ...init,
        signal,
      });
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

    async sendMessageStreaming(
      request: ChatRequest,
      onEvent: (event: SseMessageEvent) => void,
      signal?: AbortSignal,
    ): Promise<ChatResponse> {
      const streamResponse = await requestWithTimeout(
        `${baseUrl}/api/chat/stream`,
        {
          method: 'GET',
          headers: {
            Accept: 'text/event-stream',
            'X-Request-Id': request.request_id,
          },
          signal,
        },
      );
      if (!streamResponse.ok || !streamResponse.body) {
        throw new RestApiError(
          `Não foi possível abrir o stream (HTTP ${streamResponse.status})`,
          streamResponse.status,
          streamResponse.headers.get('X-Request-Id'),
        );
      }

      let connectionId: string | undefined;
      let started = false;
      let terminal = false;
      let conversationId: string | undefined;
      let responseText = '';
      let completion:
        Extract<SseMessageEvent, { event: 'message.completed' }> | undefined;
      const openTimeoutController = new AbortController();
      const streamSignal = signal
        ? AbortSignal.any([signal, openTimeoutController.signal])
        : openTimeoutController.signal;
      const openTimer = setTimeout(
        () =>
          openTimeoutController.abort(
            new DOMException(
              'Tempo para abrir o canal SSE excedido.',
              'TimeoutError',
            ),
          ),
        timeoutMs,
      );
      let opened = false;
      const closeChannel = async () => {
        if (connectionId) {
          const cleanupController = new AbortController();
          const timeout = setTimeout(() => cleanupController.abort(), 3000);
          try {
            await fetcher(
              `${baseUrl}/api/chat/stream/${encodeURIComponent(connectionId)}`,
              {
                method: 'DELETE',
                credentials: 'include',
                headers: { 'X-Request-Id': request.request_id },
                signal: cleanupController.signal,
              },
            );
          } catch {
            // A conexão pode já ter sido fechada pelo servidor ou pelo cliente.
          } finally {
            clearTimeout(timeout);
          }
        }
        connectionId = undefined;
      };

      try {
        for await (const frame of parseSseStream(
          streamResponse.body,
          streamSignal,
        )) {
          if (frame.event === 'connection.opened') {
            if (connectionId) {
              throw new SseProtocolError('Conexão SSE aberta mais de uma vez');
            }
            let connectionPayload: unknown;
            try {
              connectionPayload = JSON.parse(frame.data) as unknown;
            } catch {
              throw new SseProtocolError('Payload de conexão SSE inválido');
            }
            if (!isRecord(connectionPayload)) {
              throw new SseProtocolError('Payload de conexão SSE inválido');
            }
            connectionId = requiredString(
              connectionPayload.connectionId,
              'connectionId',
            );
            opened = true;
            clearTimeout(openTimer);
            if (
              connectionPayload.requestId !== undefined &&
              connectionPayload.requestId !== request.request_id
            ) {
              throw new SseProtocolError('requestId da conexão SSE divergente');
            }

            const postResponse = await requestWithTimeout(
              `${baseUrl}/api/chat/stream/${encodeURIComponent(connectionId)}/message`,
              {
                method: 'POST',
                headers: {
                  Accept: 'application/json',
                  'Content-Type': 'application/json',
                  'X-Request-Id': request.request_id,
                },
                body: JSON.stringify(request),
                signal,
              },
            );
            let envelope: unknown;
            try {
              envelope = (await postResponse.json()) as unknown;
            } catch {
              envelope = null;
            }
            if (
              postResponse.status !== 202 ||
              !isRecord(envelope) ||
              envelope.success !== true ||
              !isRecord(envelope.data) ||
              envelope.data.connectionId !== connectionId ||
              envelope.data.request_id !== request.request_id
            ) {
              const message =
                isRecord(envelope) && typeof envelope.error === 'string'
                  ? envelope.error
                  : `Falha ao enviar mensagem (HTTP ${postResponse.status})`;
              throw new RestApiError(
                message,
                postResponse.status,
                postResponse.headers.get('X-Request-Id'),
              );
            }
            continue;
          }

          const event = decodeMessageEvent(
            frame.event,
            frame.data,
            request,
            conversationId,
            started,
          );
          if (!event) continue;
          if (terminal) {
            throw new SseProtocolError('Evento recebido após evento terminal');
          }

          if (event.event === 'message.started') {
            started = true;
            conversationId = event.data.conversation_id;
          } else if (event.event === 'message.delta') {
            responseText += event.data.delta;
          } else if (event.event === 'message.completed') {
            terminal = true;
            completion = event;
          } else {
            terminal = true;
          }

          onEvent(event);
          if (event.event === 'message.error') {
            throw new SseMessageError(event.data.error);
          }
          if (event.event === 'message.completed') {
            reportWidget('sse', 'ok');
            // Close before the async iterator cancels the reader and the server removes its channel.
            await closeChannel();
            break;
          }
        }

        if (!completion || !conversationId) {
          throw new SseProtocolError(
            'O stream terminou sem evento de conclusão',
          );
        }
        return {
          request_id: completion.data.request_id,
          conversation_id: completion.data.conversation_id,
          message_id: completion.data.message_id,
          ai_response: responseText,
          state: 'success',
          suggestions: completion.data.suggestions,
          config: completion.data.config,
        };
      } catch (error) {
        reportWidget('sse', signal?.aborted ? 'warning' : 'error');
        if (
          !opened &&
          openTimeoutController.signal.aborted &&
          !signal?.aborted
        ) {
          throw new RestApiError(
            'O servidor não abriu o canal SSE no tempo esperado.',
            408,
            null,
            'timeout',
            error,
          );
        }
        throw error;
      } finally {
        clearTimeout(openTimer);
        await closeChannel();
      }
    },
  };
}
