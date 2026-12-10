import type {
  ChatRequest,
  ChatResponse,
  SseMessageEvent,
} from '../../types/chat-contracts';
import { parseSseStream } from '../sse/sse-parser.ts';
import {
  RestApiError,
  SseMessageError,
  SseProtocolError,
} from './restApiErrors.ts';
import {
  decodeMessageEvent,
  isRecord,
  knownSseEventName,
  requiredString,
} from './sseProtocol.ts';
import type { SseDiagnosticReporter } from './sseDiagnostics.ts';

interface SseMessageTransportOptions {
  baseUrl: string;
  fetcher: typeof fetch;
  timeoutMs: number;
  requestWithTimeout: (
    url: string,
    init: RequestInit,
    timeout?: number,
  ) => Promise<Response>;
  diagnose: SseDiagnosticReporter['diagnose'];
  errorName: SseDiagnosticReporter['errorName'];
}

export function createSseMessageTransport(options: SseMessageTransportOptions) {
  const {
    baseUrl,
    fetcher,
    timeoutMs,
    requestWithTimeout,
    diagnose,
    errorName,
  } = options;
  const diagnosticStart = () => performance.now();
  return async function sendMessageStreaming(
    request: ChatRequest,
    onEvent: (event: SseMessageEvent) => void,
    signal?: AbortSignal,
  ): Promise<ChatResponse> {
    const startedAt = diagnosticStart();
    let stageStartedAt = startedAt;
    diagnose(
      'sse.open.requested',
      request.request_id,
      startedAt,
      stageStartedAt,
    );
    let streamResponse: Response;
    try {
      streamResponse = await requestWithTimeout(`${baseUrl}/api/chat/stream`, {
        method: 'GET',
        headers: {
          Accept: 'text/event-stream',
          'X-Request-Id': request.request_id,
        },
        signal,
      });
    } catch (error) {
      diagnose(
        error instanceof RestApiError && error.code === 'timeout'
          ? 'sse.open.timeout'
          : 'sse.open.failed',
        request.request_id,
        startedAt,
        stageStartedAt,
        { errorName: errorName(error) },
      );
      throw error;
    }
    diagnose(
      'sse.open.response_received',
      request.request_id,
      startedAt,
      stageStartedAt,
      {
        status: streamResponse.status,
      },
    );
    stageStartedAt = diagnosticStart();
    if (!streamResponse.ok || !streamResponse.body) {
      diagnose(
        'sse.open.failed',
        request.request_id,
        startedAt,
        stageStartedAt,
        {
          status: streamResponse.status,
        },
      );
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
    let phase: 'opening' | 'streaming' = 'opening';

    try {
      for await (const frame of parseSseStream(
        streamResponse.body,
        streamSignal,
      )) {
        diagnose(
          'sse.event.received',
          request.request_id,
          startedAt,
          stageStartedAt,
          {
            eventName: knownSseEventName(frame.event),
          },
        );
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
          diagnose(
            'sse.connection_opened.parsed',
            request.request_id,
            startedAt,
            stageStartedAt,
            {
              requestIdMatched:
                connectionPayload.requestId === undefined ||
                connectionPayload.requestId === request.request_id,
            },
          );
          connectionId = requiredString(
            connectionPayload.connectionId,
            'connectionId',
          );
          diagnose(
            'sse.connection_id.validated',
            request.request_id,
            startedAt,
            stageStartedAt,
            {
              connectionIdLength: connectionId.length,
            },
          );
          opened = true;
          clearTimeout(openTimer);
          if (
            connectionPayload.requestId !== undefined &&
            connectionPayload.requestId !== request.request_id
          ) {
            throw new SseProtocolError('requestId da conexão SSE divergente');
          }

          phase = 'streaming';
          stageStartedAt = diagnosticStart();
          diagnose(
            'sse.post.requested',
            request.request_id,
            startedAt,
            stageStartedAt,
            {
              connectionIdLength: connectionId.length,
            },
          );
          let postResponse: Response;
          try {
            postResponse = await requestWithTimeout(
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
          } catch (error) {
            diagnose(
              'sse.post.failed',
              request.request_id,
              startedAt,
              stageStartedAt,
              {
                errorName: errorName(error),
                connectionIdLength: connectionId.length,
              },
            );
            throw error;
          }
          diagnose(
            'sse.post.response_received',
            request.request_id,
            startedAt,
            stageStartedAt,
            {
              status: postResponse.status,
              connectionIdLength: connectionId.length,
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
        if (event.event === 'message.completed') break;
      }

      if (!completion || !conversationId) {
        throw new SseProtocolError('O stream terminou sem evento de conclusão');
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
      if (!opened && openTimeoutController.signal.aborted && !signal?.aborted) {
        diagnose(
          'sse.open.timeout',
          request.request_id,
          startedAt,
          stageStartedAt,
          {
            errorName: errorName(error),
          },
        );
        throw new RestApiError(
          'O servidor não abriu o canal SSE no tempo esperado.',
          408,
          null,
          'timeout',
          error,
        );
      }
      diagnose(
        phase === 'opening' ? 'sse.open.failed' : 'sse.stream.failed',
        request.request_id,
        startedAt,
        stageStartedAt,
        { errorName: errorName(error) },
      );
      throw error;
    } finally {
      clearTimeout(openTimer);
      if (connectionId) {
        const cleanupController = new AbortController();
        const timeout = setTimeout(() => cleanupController.abort(), 3000);
        try {
          await fetcher(
            `${baseUrl}/api/chat/stream/${encodeURIComponent(connectionId)}`,
            {
              method: 'DELETE',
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
    }
  };
}
