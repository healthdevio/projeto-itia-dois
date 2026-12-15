import type { ResolvedClientConfig } from '../config/client-config.js';
import type { ChatRequest } from '../contracts.js';
import {
  CHAT_CONFIG_LANGUAGES,
  CHAT_CONFIG_RESPONSE_LENGTHS,
  CHAT_CONFIG_TONES,
} from '../contracts.js';
import { ChatOmniaError } from '../errors/sdk-error.js';
import type {
  ChatOmniaStreamEvent,
  SseConnectionOpened,
  StreamMessageOptions,
  StreamMessageResult,
} from './sse-contracts.js';

interface SseFrame {
  event: string;
  data: string;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function parseFrame(block: string): SseFrame | undefined {
  let event = 'message';
  const data: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (!line || line.startsWith(':')) continue;
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
    if (field === 'event') event = value;
    if (field === 'data') data.push(value);
  }
  return data.length ? { event, data: data.join('\n') } : undefined;
}

async function* readSse(
  response: Response,
  signal?: AbortSignal,
): AsyncGenerator<SseFrame> {
  if (!response.body) {
    throw new ChatOmniaError('A resposta SSE não contém um fluxo legível.', {
      code: 'INVALID_RESPONSE',
      status: response.status,
    });
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      if (signal?.aborted) {
        throw new ChatOmniaError('Requisição cancelada.', { code: 'CANCELED' });
      }
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        const frame = parseFrame(block);
        if (frame) yield frame;
      }
      if (done) return;
    }
  } catch (cause) {
    if (
      signal?.aborted ||
      (cause instanceof Error && cause.name === 'AbortError')
    ) {
      throw new ChatOmniaError('Requisição cancelada.', {
        code: 'CANCELED',
        cause,
      });
    }
    if (cause instanceof ChatOmniaError) throw cause;
    throw new ChatOmniaError('Falha ao ler o fluxo SSE do Chat Omnia.', {
      code: 'STREAM',
      cause,
    });
  } finally {
    reader.releaseLock();
  }
}

function parseJson<T>(text: string, description: string): T {
  try {
    return JSON.parse(text) as T;
  } catch (cause) {
    throw new ChatOmniaError(`${description} contém JSON inválido.`, {
      code: 'PARSING',
      cause,
    });
  }
}

function isSuggestionList(
  value: unknown,
): value is StreamMessageResult['suggestions'] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        !!item &&
        typeof item === 'object' &&
        typeof (item as Record<string, unknown>).suggestion_id === 'string' &&
        typeof (item as Record<string, unknown>).text === 'string',
    )
  );
}

function isChatConfig(value: unknown): value is StreamMessageResult['config'] {
  if (!value || typeof value !== 'object') return false;
  const config = value as Record<string, unknown>;
  return (
    typeof config.language === 'string' &&
    CHAT_CONFIG_LANGUAGES.includes(
      config.language as (typeof CHAT_CONFIG_LANGUAGES)[number],
    ) &&
    typeof config.tone === 'string' &&
    CHAT_CONFIG_TONES.includes(
      config.tone as (typeof CHAT_CONFIG_TONES)[number],
    ) &&
    typeof config.response_length === 'string' &&
    CHAT_CONFIG_RESPONSE_LENGTHS.includes(
      config.response_length as (typeof CHAT_CONFIG_RESPONSE_LENGTHS)[number],
    )
  );
}

export class ChatOmniaStreamClient {
  constructor(private readonly config: ResolvedClientConfig) {}

  async sendMessage(
    request: ChatRequest,
    options: StreamMessageOptions = {},
  ): Promise<StreamMessageResult> {
    const headers = new Headers(this.config.headers);
    headers.set('Accept', 'text/event-stream');
    headers.set('X-Request-Id', request.request_id);
    let connectionId: string | undefined;
    let completed: StreamMessageResult | undefined;
    let responseText = '';
    let started = false;
    let conversationId: string | undefined;
    let messageId: string | undefined;

    try {
      let openedResponse: Response;
      try {
        openedResponse = await this.config.fetch(
          `${this.config.baseUrl}/api/chat/stream`,
          {
            headers,
            signal: options.signal,
            credentials: 'include',
          },
        );
      } catch (cause) {
        throw new ChatOmniaError(
          options.signal?.aborted
            ? 'Requisição cancelada.'
            : 'Falha ao abrir o fluxo SSE do Chat Omnia.',
          { code: options.signal?.aborted ? 'CANCELED' : 'NETWORK', cause },
        );
      }
      if (!openedResponse.ok) {
        throw new ChatOmniaError(
          `A API respondeu com HTTP ${openedResponse.status}.`,
          {
            code: 'HTTP',
            status: openedResponse.status,
            requestId: openedResponse.headers.get('X-Request-Id') ?? undefined,
          },
        );
      }

      const frames = readSse(openedResponse, options.signal);
      const opening = await frames.next();
      if (opening.done || opening.value.event !== 'connection.opened') {
        throw new ChatOmniaError(
          'O fluxo SSE não iniciou com connection.opened.',
          { code: 'INVALID_RESPONSE' },
        );
      }
      const opened = parseJson<SseConnectionOpened>(
        opening.value.data,
        'Evento connection.opened',
      );
      if (!isNonEmptyString(opened.connectionId)) {
        throw new ChatOmniaError('Evento connection.opened sem connectionId.', {
          code: 'INVALID_RESPONSE',
        });
      }
      if (opened.requestId && opened.requestId !== request.request_id) {
        throw new ChatOmniaError(
          'Evento connection.opened tem requestId incompatível.',
          { code: 'INVALID_RESPONSE' },
        );
      }
      connectionId = opened.connectionId;

      const postHeaders = new Headers(this.config.headers);
      postHeaders.set('Content-Type', 'application/json');
      postHeaders.set('X-Request-Id', request.request_id);
      let accepted: Response;
      try {
        accepted = await this.config.fetch(
          `${this.config.baseUrl}/api/chat/stream/${encodeURIComponent(connectionId)}/message`,
          {
            method: 'POST',
            headers: postHeaders,
            body: JSON.stringify(request),
            signal: options.signal,
            credentials: 'include',
          },
        );
      } catch (cause) {
        throw new ChatOmniaError(
          options.signal?.aborted
            ? 'Requisição cancelada.'
            : 'Falha ao enviar mensagem ao fluxo SSE.',
          { code: options.signal?.aborted ? 'CANCELED' : 'NETWORK', cause },
        );
      }
      if (accepted.status !== 202) {
        throw new ChatOmniaError(
          `A API respondeu com HTTP ${accepted.status} ao aceitar a mensagem.`,
          {
            code: 'HTTP',
            status: accepted.status,
            requestId: accepted.headers.get('X-Request-Id') ?? undefined,
          },
        );
      }
      const ack = (await accepted.json().catch((cause: unknown) => {
        throw new ChatOmniaError('Confirmação de envio SSE inválida.', {
          code: 'INVALID_RESPONSE',
          status: accepted.status,
          cause,
        });
      })) as {
        success?: boolean;
        data?: { connectionId?: string; request_id?: string };
        error?: string;
      };
      if (
        ack.success !== true ||
        ack.data?.connectionId !== connectionId ||
        ack.data.request_id !== request.request_id
      ) {
        throw new ChatOmniaError(
          ack.error ?? 'Confirmação SSE não corresponde à requisição.',
          { code: 'INVALID_RESPONSE', status: accepted.status },
        );
      }

      for await (const frame of frames) {
        if (
          ![
            'message.started',
            'message.delta',
            'message.completed',
            'message.error',
          ].includes(frame.event)
        ) {
          continue;
        }
        const data = parseJson<unknown>(frame.data, `Evento ${frame.event}`);
        if (!data || typeof data !== 'object') {
          throw new ChatOmniaError(`Payload inválido em ${frame.event}.`, {
            code: 'INVALID_RESPONSE',
          });
        }
        const correlated = data as Record<string, unknown>;
        if (
          correlated.request_id !== request.request_id ||
          !isNonEmptyString(correlated.conversation_id) ||
          !isNonEmptyString(correlated.message_id)
        ) {
          throw new ChatOmniaError('Evento SSE com correlação incompatível.', {
            code: 'INVALID_RESPONSE',
          });
        }

        if (frame.event === 'message.started') {
          if (started || correlated.state !== 'streaming') {
            throw new ChatOmniaError(
              'Evento message.started fora de ordem ou inválido.',
              { code: 'INVALID_RESPONSE' },
            );
          }
          started = true;
          conversationId = correlated.conversation_id;
          messageId = correlated.message_id;
        } else if (frame.event === 'message.delta') {
          if (
            !started ||
            typeof correlated.delta !== 'string' ||
            correlated.conversation_id !== conversationId ||
            correlated.message_id !== messageId
          ) {
            throw new ChatOmniaError(
              'Evento message.delta fora de ordem ou inválido.',
              { code: 'INVALID_RESPONSE' },
            );
          }
          responseText += correlated.delta;
        } else if (frame.event === 'message.completed') {
          if (
            !started ||
            correlated.state !== 'success' ||
            correlated.conversation_id !== conversationId ||
            correlated.message_id !== messageId ||
            !isSuggestionList(correlated.suggestions) ||
            !isChatConfig(correlated.config)
          ) {
            throw new ChatOmniaError(
              'Evento message.completed fora de ordem ou inválido.',
              { code: 'INVALID_RESPONSE' },
            );
          }
          completed = {
            request_id: request.request_id,
            conversation_id: correlated.conversation_id,
            message_id: correlated.message_id,
            ai_response: responseText,
            state: 'success',
            suggestions:
              correlated.suggestions as StreamMessageResult['suggestions'],
            config: correlated.config as StreamMessageResult['config'],
          };
          options.onEvent?.({
            event: frame.event,
            data,
          } as ChatOmniaStreamEvent);
          break;
        } else {
          if (
            !started ||
            correlated.conversation_id !== conversationId ||
            correlated.message_id !== messageId ||
            correlated.state !== 'error' ||
            !isNonEmptyString(correlated.error)
          ) {
            throw new ChatOmniaError(
              'Evento message.error fora de ordem ou inválido.',
              { code: 'INVALID_RESPONSE' },
            );
          }
          options.onEvent?.({
            event: frame.event,
            data,
          } as ChatOmniaStreamEvent);
          throw new ChatOmniaError(correlated.error, { code: 'STREAM' });
        }

        options.onEvent?.({ event: frame.event, data } as ChatOmniaStreamEvent);
      }
      if (!completed) {
        throw new ChatOmniaError(
          'O fluxo SSE terminou sem message.completed.',
          { code: 'STREAM' },
        );
      }
      return completed;
    } finally {
      if (connectionId) {
        try {
          const deleteHeaders = new Headers(this.config.headers);
          deleteHeaders.set('X-Request-Id', request.request_id);
          await this.config.fetch(
            `${this.config.baseUrl}/api/chat/stream/${encodeURIComponent(connectionId)}`,
            {
              method: 'DELETE',
              headers: deleteHeaders,
              credentials: 'include',
            },
          );
        } catch {
          // O backend também fecha canais ao detectar o encerramento do cliente.
        }
      }
    }
  }
}

export type {
  StreamMessageOptions,
  StreamMessageResult,
} from './sse-contracts.js';
