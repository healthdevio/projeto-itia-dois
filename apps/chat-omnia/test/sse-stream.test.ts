import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import type { ChatRequest } from '../src/types/chat-contracts.ts';
import type { SseDiagnostic } from '../src/transport/rest/restChatDataSource.ts';
import {
  createRestChatDataSource,
  RestApiError,
  SseProtocolError,
} from '../src/transport/rest/restChatDataSource.ts';
import { parseSseStream } from '../src/transport/sse/sse-parser.ts';
import { getStreamFailureMessage } from '../src/transport/sse/stream-error-message.ts';
import {
  appendAssistantDelta,
  ensureAssistantMessage,
  markAssistantMessageIncomplete,
} from '../src/interface/messages/streamed-message.ts';
import type { ChatMessage } from '../src/interface/messages/MessageItem.tsx';

const request: ChatRequest = {
  request_id: 'req-front-test',
  message_id: 'msg-front-test',
  message: 'pergunta',
  origin: 'frontend',
};

function streamFrom(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

function encodedChunks(text: string, chunkSize = 5): Uint8Array[] {
  const encoded = new TextEncoder().encode(text);
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < encoded.length; offset += chunkSize) {
    chunks.push(encoded.slice(offset, offset + chunkSize));
  }
  return chunks;
}

function eventFrame(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

function messageEvent(
  conversationId: string,
  event:
    'message.started' | 'message.delta' | 'message.completed' | 'message.error',
  fields: Record<string, unknown>,
): string {
  return eventFrame(event, {
    request_id: request.request_id,
    conversation_id: conversationId,
    message_id: request.message_id,
    ...fields,
  });
}

describe('parser SSE do Chat Omnia', () => {
  it('remonta eventos divididos, múltiplos campos data, ID e Unicode', async () => {
    const input = [
      ': keep-alive\r\n',
      'event: message.delta\r\nid: event-7\r\ndata: primeira linha\r\n',
      'data: Olá 🌍\r\n\r\n',
      'event: message.completed\ndata: fim\n\n',
    ].join('');
    const events = [];
    for await (const event of parseSseStream(
      streamFrom(encodedChunks(input, 3)),
    )) {
      events.push(event);
    }

    assert.deepEqual(events, [
      {
        event: 'message.delta',
        id: 'event-7',
        data: 'primeira linha\nOlá 🌍',
      },
      { event: 'message.completed', data: 'fim' },
    ]);
  });

  it('não despacha um evento incompleto no fim do fluxo', async () => {
    const events = [];
    for await (const event of parseSseStream(
      streamFrom(encodedChunks('event: message.delta\ndata: parcial')),
    )) {
      events.push(event);
    }
    assert.deepEqual(events, []);
  });
});

describe('mensagens de erro do fluxo SSE', () => {
  it('diferencia timeout, falha de rede e rejeição de autenticação', () => {
    assert.match(
      getStreamFailureMessage(
        new RestApiError('timeout', 408, null, 'timeout'),
      ),
      /não abriu a tempo/i,
    );
    assert.match(
      getStreamFailureMessage(new RestApiError('network', 0, null, 'network')),
      /não foi possível conectar/i,
    );
    assert.match(
      getStreamFailureMessage(new RestApiError('unauthorized', 401)),
      /não foi autorizada/i,
    );
  });
});

describe('streamed message helper', () => {
  it('creates one assistant row and appends deltas in order', () => {
    const userMessage: ChatMessage = {
      message_id: request.message_id,
      content: request.message,
      author: 'user',
    };
    const assistantId = `${request.message_id}-ai`;
    let messages = [userMessage];

    messages = ensureAssistantMessage(messages, assistantId);
    messages = ensureAssistantMessage(messages, assistantId);
    messages = appendAssistantDelta(messages, assistantId, 'Hello ');
    messages = appendAssistantDelta(messages, assistantId, 'mundo');

    assert.equal(messages.length, 2);
    assert.equal(messages[1].message_id, assistantId);
    assert.equal(messages[1].content, 'Hello mundo');
    assert.equal(messages[0], userMessage);
  });

  it('marca texto parcial como incompleto sem alterar a mensagem do usuário', () => {
    const messages: ChatMessage[] = [
      { message_id: request.message_id, content: 'pergunta', author: 'user' },
      {
        message_id: `${request.message_id}-ai`,
        content: 'parte recebida',
        author: 'omnia',
      },
    ];

    const result = markAssistantMessageIncomplete(
      messages,
      `${request.message_id}-ai`,
    );

    assert.equal(result[0].incomplete, undefined);
    assert.equal(result[1].content, 'parte recebida');
    assert.equal(result[1].incomplete, true);
  });
});

describe('ChatDataSource REST + SSE', () => {
  it('rotaciona conversa com POST sem payload e interpreta a resposta do backend', async () => {
    let capturedUrl = '';
    let capturedMethod = '';
    let capturedBody: BodyInit | null | undefined;
    const conversation = {
      id: 'conv-created',
      state: 'idle' as const,
      messages: [],
      created_at: '2026-12-10T12:00:00.000Z',
      updated_at: '2026-12-10T12:00:00.000Z',
    };
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher: async (input, init) => {
        capturedUrl = String(input);
        capturedMethod = init?.method ?? '';
        capturedBody = init?.body;
        return Response.json({ success: true, data: conversation });
      },
    });

    assert.deepEqual(await source.startNewConversation(), conversation);
    assert.equal(capturedUrl, 'http://localhost:3000/api/conversations/rotate');
    assert.equal(capturedMethod, 'POST');
    assert.equal(capturedBody, undefined);
  });

  it('usa POST e DELETE nos endpoints de gerenciamento de sugestões', async () => {
    const calls: Array<{ url: string; method: string; body?: string }> = [];
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher: async (input, init) => {
        const call: { url: string; method: string; body?: string } = {
          url: String(input),
          method: init?.method ?? '',
        };
        if (typeof init?.body === 'string') call.body = init.body;
        calls.push(call);
        return init?.method === 'POST'
          ? Response.json({
              success: true,
              data: {
                suggestions: [{ suggestion_id: 'sg-2', text: 'Suporte' }],
              },
            })
          : Response.json({ success: true, data: { deleted: 1 } });
      },
    });

    assert.deepEqual(
      await source.addSuggestions([{ suggestion_id: 'sg-2', text: 'Suporte' }]),
      [{ suggestion_id: 'sg-2', text: 'Suporte' }],
    );
    assert.equal(await source.clearSuggestions(), 1);
    assert.deepEqual(calls, [
      {
        url: 'http://localhost:3000/api/suggestions',
        method: 'POST',
        body: '[{"suggestion_id":"sg-2","text":"Suporte"}]',
      },
      { url: 'http://localhost:3000/api/suggestions', method: 'DELETE' },
    ]);
  });

  it('preserva códigos HTTP de erro para diagnóstico consistente', async () => {
    for (const status of [400, 401, 403, 404, 405, 500]) {
      const source = createRestChatDataSource({
        baseUrl: 'http://localhost:3000',
        fetcher: async () =>
          Response.json(
            { success: false, error: `HTTP ${status}` },
            { status },
          ),
      });

      await assert.rejects(
        source.startNewConversation(),
        (error: unknown) =>
          error instanceof RestApiError && error.status === status,
        `deve preservar o status ${status}`,
      );
    }
  });

  it('carrega sugestões pelo endpoint REST sem enviar token', async () => {
    let url = '';
    let headers = new Headers();
    const fetcher: typeof fetch = async (input, init) => {
      url = String(input);
      headers = new Headers(init?.headers);
      return Response.json({
        success: true,
        data: { suggestions: [{ suggestion_id: 'sg-1', text: 'Ajuda' }] },
      });
    };
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher,
    });

    assert.deepEqual(await source.getSuggestions(), [
      { suggestion_id: 'sg-1', text: 'Ajuda' },
    ]);
    assert.equal(url, 'http://localhost:3000/api/suggestions');
    assert.equal(headers.has('Authorization'), false);
  });

  it('propaga cancelamento de leituras REST iniciais ao fetch', async () => {
    const controller = new AbortController();
    controller.abort();
    let receivedSignal: AbortSignal | null | undefined;
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher: async (_input, init) => {
        receivedSignal = init?.signal;
        throw new DOMException('Aborted', 'AbortError');
      },
    });

    await assert.rejects(source.getSuggestions(controller.signal), {
      name: 'AbortError',
    });
    assert.equal(receivedSignal?.aborted, true);
  });

  it('carrega conversas anteriores do campo history de /current', async () => {
    let url = '';
    const olderConversation = {
      id: 'conv-older',
      state: 'success' as const,
      messages: [],
      created_at: '2026-12-01T10:00:00.000Z',
      updated_at: '2026-12-01T10:05:00.000Z',
    };
    const fetcher: typeof fetch = async (input) => {
      url = String(input);
      return Response.json({
        success: true,
        data: {
          id: 'conv-active',
          state: 'idle',
          messages: [],
          active_conversation: {
            ...olderConversation,
            id: 'conv-active',
            state: 'idle',
          },
          history: [olderConversation],
        },
      });
    };
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher,
    });

    assert.deepEqual(await source.getHistory(), [olderConversation]);
    assert.equal(url, 'http://localhost:3000/api/conversations/current');
  });

  it('normaliza falha de rede', async () => {
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher: async () => {
        throw new TypeError('socket unavailable');
      },
    });

    await assert.rejects(
      source.getCurrentConversation(),
      (error: unknown) =>
        error instanceof RestApiError &&
        error.status === 0 &&
        error.code === 'network',
    );
  });

  it('normalizes request timeout', async () => {
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      timeoutMs: 5,
      fetcher: (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(init.signal?.reason),
            { once: true },
          );
        }),
    });

    await assert.rejects(
      source.getCurrentConversation(),
      (error: unknown) =>
        error instanceof RestApiError &&
        error.status === 408 &&
        error.code === 'timeout',
    );
  });

  it('times out when connection.opened is missing', async () => {
    const diagnostics: SseDiagnostic[] = [];
    const pendingStream = new ReadableStream<Uint8Array>({
      pull() {
        return new Promise<void>(() => undefined);
      },
    });
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      timeoutMs: 5,
      onSseDiagnostic: (event) => diagnostics.push(event),
      fetcher: async () =>
        new Response(pendingStream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
    });

    await assert.rejects(
      source.sendMessageStreaming(request, () => undefined),
      (error: unknown) =>
        error instanceof RestApiError &&
        error.status === 408 &&
        error.code === 'timeout',
    );
    assert.equal(
      diagnostics.some(({ event }) => event === 'sse.open.timeout'),
      true,
    );
  });
});

describe('ChatDataSource REST + SSE', () => {
  it('normaliza rejeição HTTP do endpoint de envio', async () => {
    const fetcher: typeof fetch = async (_input, init) => {
      if (init?.method === 'GET') {
        return new Response(
          streamFrom(
            encodedChunks(
              eventFrame('connection.opened', { connectionId: 'sse-http' }),
            ),
          ),
          { status: 200 },
        );
      }
      if (init?.method === 'POST') {
        return Response.json(
          { success: false, error: 'Requisição inválida' },
          { status: 400 },
        );
      }
      return Response.json({ success: true });
    };
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher,
    });

    await assert.rejects(
      source.sendMessageStreaming(request, () => undefined),
      (error: unknown) =>
        error instanceof RestApiError &&
        error.status === 400 &&
        error.code === 'http',
    );
  });

  it('envia REST após connection.opened, valida correlação e agrega deltas na interface', async () => {
    const connectionId = 'sse-test';
    const conversationId = 'conv-test';
    const frames = [
      eventFrame('connection.opened', {
        connectionId,
        requestId: request.request_id,
      }),
      messageEvent(conversationId, 'message.started', { state: 'streaming' }),
      messageEvent(conversationId, 'message.delta', { delta: 'parte 1 ' }),
      messageEvent(conversationId, 'message.delta', { delta: 'parte 2' }),
      messageEvent(conversationId, 'message.completed', {
        state: 'success',
        suggestions: [],
        config: {
          language: 'pt-BR',
          tone: 'neutral',
          response_length: 'standard',
        },
      }),
    ];
    const calls: { url: string; method: string; headers: Headers }[] = [];
    const fetcher: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method, headers: new Headers(init?.headers) });
      if (method === 'GET') {
        return new Response(streamFrom(encodedChunks(frames.join(''), 37)), {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        });
      }
      if (method === 'POST') {
        assert.equal(
          JSON.parse(String(init?.body)).message_id,
          request.message_id,
        );
        return Response.json(
          {
            success: true,
            data: { connectionId, request_id: request.request_id },
          },
          { status: 202 },
        );
      }
      return Response.json({ success: true, data: { connectionId } });
    };
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000/',
      fetcher,
    });
    const userMessage: ChatMessage = {
      message_id: request.message_id,
      content: request.message,
      author: 'user',
    };
    let messages = [userMessage];
    const received: string[] = [];
    const result = await source.sendMessageStreaming(request, (event) => {
      received.push(event.event);
      if (event.event === 'message.started') {
        messages = ensureAssistantMessage(messages, `${request.message_id}-ai`);
      } else if (event.event === 'message.delta') {
        messages = appendAssistantDelta(
          messages,
          `${request.message_id}-ai`,
          event.data.delta,
        );
      }
    });

    assert.deepEqual(received, [
      'message.started',
      'message.delta',
      'message.delta',
      'message.completed',
    ]);
    assert.equal(result.ai_response, 'parte 1 parte 2');
    assert.equal(result.conversation_id, conversationId);
    assert.deepEqual(
      messages.map(({ message_id, content }) => [message_id, content]),
      [
        [request.message_id, 'pergunta'],
        [`${request.message_id}-ai`, 'parte 1 parte 2'],
      ],
    );
    assert.deepEqual(
      calls.map(({ method }) => method),
      ['GET', 'POST', 'DELETE'],
    );
    assert.equal(calls[0].url, 'http://localhost:3000/api/chat/stream');
    assert.equal(calls[0].headers.get('X-Request-Id'), request.request_id);
    assert.equal(calls[1].headers.get('Content-Type'), 'application/json');
    assert.equal(calls[1].headers.has('Authorization'), false);
  });

  it('registra os marcos do handshake sem registrar conteúdo da mensagem', async () => {
    const diagnostics: SseDiagnostic[] = [];
    const connectionId = 'diagnostic-connection';
    const frames = [
      eventFrame('connection.opened', {
        connectionId,
        requestId: request.request_id,
      }),
      messageEvent('diagnostic-conv', 'message.started', {
        state: 'streaming',
      }),
      messageEvent('diagnostic-conv', 'message.delta', {
        delta: 'segredo da resposta',
      }),
      messageEvent('diagnostic-conv', 'message.completed', {
        state: 'success',
        suggestions: [],
        config: {
          language: 'pt-BR',
          tone: 'neutral',
          response_length: 'standard',
        },
      }),
    ].join('');
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      onSseDiagnostic: (entry) => diagnostics.push(entry),
      fetcher: async (_input, init) => {
        if (init?.method === 'GET') {
          return new Response(streamFrom(encodedChunks(frames)), {
            status: 200,
          });
        }
        if (init?.method === 'POST') {
          return Response.json(
            {
              success: true,
              data: { connectionId, request_id: request.request_id },
            },
            { status: 202 },
          );
        }
        return Response.json({ success: true });
      },
    });

    await source.sendMessageStreaming(request, () => undefined);

    assert.deepEqual(
      diagnostics.map(({ event }) => event),
      [
        'sse.open.requested',
        'sse.open.response_received',
        'sse.event.received',
        'sse.connection_opened.parsed',
        'sse.connection_id.validated',
        'sse.post.requested',
        'sse.post.response_received',
        'sse.event.received',
        'sse.event.received',
        'sse.event.received',
      ],
    );
    assert.equal(
      JSON.stringify(diagnostics).includes('segredo da resposta'),
      false,
    );
    assert.equal(JSON.stringify(diagnostics).includes(request.message), false);
  });

  it('não envia POST se connectionId estiver ausente ou se requestId divergir', async () => {
    for (const openedPayload of [
      { connectionId: '' },
      { connectionId: 'sse-mismatch', requestId: 'outro-request' },
    ]) {
      const methods: string[] = [];
      const source = createRestChatDataSource({
        baseUrl: 'http://localhost:3000',
        fetcher: async (_input, init) => {
          const method = init?.method ?? 'GET';
          methods.push(method);
          if (method === 'GET') {
            return new Response(
              streamFrom(
                encodedChunks(eventFrame('connection.opened', openedPayload)),
              ),
              { status: 200 },
            );
          }
          return Response.json({ success: true });
        },
      });

      await assert.rejects(
        source.sendMessageStreaming(request, () => undefined),
        SseProtocolError,
      );
      assert.equal(methods.includes('POST'), false);
      assert.equal(methods[0], 'GET');
    }
  });

  it('não envia POST se o GET terminar antes de connection.opened', async () => {
    const methods: string[] = [];
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher: async (_input, init) => {
        methods.push(init?.method ?? 'GET');
        return new Response(streamFrom(encodedChunks(': ping\n\n')), {
          status: 200,
        });
      },
    });

    await assert.rejects(
      source.sendMessageStreaming(request, () => undefined),
      SseProtocolError,
    );
    assert.deepEqual(methods, ['GET']);
  });

  it('não envia POST quando o consumidor cancela durante a abertura', async () => {
    const methods: string[] = [];
    const controller = new AbortController();
    let streamController!: ReadableStreamDefaultController<Uint8Array>;
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher: async (_input, init) => {
        methods.push(init?.method ?? 'GET');
        return new Response(
          new ReadableStream<Uint8Array>({
            start(stream) {
              streamController = stream;
            },
          }),
          { status: 200 },
        );
      },
    });

    const completion = source.sendMessageStreaming(
      request,
      () => undefined,
      controller.signal,
    );
    streamController.enqueue(new TextEncoder().encode(': ping\n\n'));
    controller.abort(new DOMException('cancelled', 'AbortError'));
    await assert.rejects(completion);
    assert.deepEqual(methods, ['GET']);
  });

  it('aguarda o frame connection.opened completo antes do POST e ignora heartbeat', async () => {
    const connectionId = 'sse-delayed-open';
    const conversationId = 'conv-delayed-open';
    let streamController!: ReadableStreamDefaultController<Uint8Array>;
    const calls: string[] = [];
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      timeoutMs: 2_000,
      fetcher: async (_input, init) => {
        const method = init?.method ?? 'GET';
        calls.push(method);
        if (method === 'GET') {
          return new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                streamController = controller;
              },
            }),
            { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
          );
        }
        return Response.json(
          {
            success: true,
            data: { connectionId, request_id: request.request_id },
          },
          { status: 202 },
        );
      },
    });

    const completion = source.sendMessageStreaming(request, () => undefined);
    streamController.enqueue(
      new TextEncoder().encode(
        `event: connection.opened\ndata: {"connectionId":"${connectionId}",`,
      ),
    );
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual(calls, ['GET']);

    streamController.enqueue(
      new TextEncoder().encode(
        `"requestId":"${request.request_id}"}\n\n: keep-alive\n\n${messageEvent(conversationId, 'message.started', { state: 'streaming' })}${messageEvent(conversationId, 'message.delta', { delta: 'ok' })}${messageEvent(
          conversationId,
          'message.completed',
          {
            state: 'success',
            suggestions: [],
            config: {
              language: 'pt-BR',
              tone: 'neutral',
              response_length: 'standard',
            },
          },
        )}`,
      ),
    );
    streamController.close();

    const result = await completion;
    assert.deepEqual(calls, ['GET', 'POST', 'DELETE']);
    assert.equal(result.ai_response, 'ok');
  });

  it('rejeita correlação SSE incompatível e fecha a conexão', async () => {
    let closed = false;
    const invalid = [
      eventFrame('connection.opened', { connectionId: 'sse-invalid' }),
      eventFrame('message.started', {
        request_id: 'outro-request',
        conversation_id: 'conv-test',
        message_id: request.message_id,
        state: 'streaming',
      }),
    ].join('');
    const fetcher: typeof fetch = async (_input, init) => {
      if (init?.method === 'GET') {
        return new Response(streamFrom(encodedChunks(invalid)), {
          status: 200,
        });
      }
      if (init?.method === 'POST') {
        return Response.json(
          {
            success: true,
            data: {
              connectionId: 'sse-invalid',
              request_id: request.request_id,
            },
          },
          { status: 202 },
        );
      }
      closed = true;
      return Response.json({ success: true });
    };
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher,
    });

    await assert.rejects(
      source.sendMessageStreaming(request, () => undefined),
      SseProtocolError,
    );
    assert.equal(closed, true);
  });

  it('preserva erro terminal e não trata a geração como sucesso', async () => {
    const conversationId = 'conv-error';
    const frames = [
      eventFrame('connection.opened', { connectionId: 'sse-error' }),
      messageEvent(conversationId, 'message.started', { state: 'streaming' }),
      messageEvent(conversationId, 'message.delta', { delta: 'parcial' }),
      messageEvent(conversationId, 'message.error', {
        state: 'error',
        error: 'Falha segura',
      }),
    ].join('');
    let closed = false;
    const fetcher: typeof fetch = async (_input, init) => {
      if (init?.method === 'GET') {
        return new Response(streamFrom(encodedChunks(frames)), { status: 200 });
      }
      if (init?.method === 'POST') {
        return Response.json(
          {
            success: true,
            data: { connectionId: 'sse-error', request_id: request.request_id },
          },
          { status: 202 },
        );
      }
      closed = true;
      throw new TypeError('DELETE cleanup failed');
    };
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher,
    });
    const received: string[] = [];
    const assistantMessageId = `${request.message_id}-ai`;
    let messages: ChatMessage[] = [
      {
        message_id: request.message_id,
        content: request.message,
        author: 'user',
      },
    ];

    await assert.rejects(
      source.sendMessageStreaming(request, (event) => {
        received.push(event.event);
        if (event.event === 'message.started') {
          messages = ensureAssistantMessage(messages, assistantMessageId);
        } else if (event.event === 'message.delta') {
          messages = appendAssistantDelta(
            messages,
            assistantMessageId,
            event.data.delta,
          );
        }
      }),
      /Falha segura/,
    );
    assert.deepEqual(received, [
      'message.started',
      'message.delta',
      'message.error',
    ]);
    assert.equal(closed, true);
    assert.equal(messages.length, 2);
    assert.equal(messages[1].content, 'parcial');
  });

  it('propaga cancelamento local e solicita encerramento da conexão', async () => {
    const controller = new AbortController();
    const frames = [
      eventFrame('connection.opened', { connectionId: 'sse-abort' }),
      messageEvent('conv-abort', 'message.started', { state: 'streaming' }),
      messageEvent('conv-abort', 'message.delta', { delta: 'parcial' }),
      messageEvent('conv-abort', 'message.completed', {
        state: 'success',
        suggestions: [],
        config: {
          language: 'pt-BR',
          tone: 'neutral',
          response_length: 'standard',
        },
      }),
    ].join('');
    let closed = false;
    const fetcher: typeof fetch = async (_input, init) => {
      if (init?.method === 'GET') {
        return new Response(streamFrom(encodedChunks(frames)), { status: 200 });
      }
      if (init?.method === 'POST') {
        return Response.json(
          {
            success: true,
            data: { connectionId: 'sse-abort', request_id: request.request_id },
          },
          { status: 202 },
        );
      }
      closed = true;
      return Response.json({ success: true });
    };
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher,
    });

    await assert.rejects(
      source.sendMessageStreaming(
        request,
        (event) => {
          if (event.event === 'message.delta') controller.abort();
        },
        controller.signal,
      ),
      { name: 'AbortError' },
    );
    assert.equal(closed, true);
  });

  it('keeps the synchronous REST endpoint available', async () => {
    let url = '';
    const fetcher: typeof fetch = async (input) => {
      url = String(input);
      return Response.json({
        success: true,
        data: {
          request_id: request.request_id,
          conversation_id: 'conv-rest',
          message_id: request.message_id,
          ai_response: 'resposta REST',
          state: 'success',
          suggestions: [],
          config: {
            language: 'pt-BR',
            tone: 'neutral',
            response_length: 'standard',
          },
        },
      });
    };
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher,
    });
    const response = await source.sendMessage(request);

    assert.equal(url, 'http://localhost:3000/api/messages');
    assert.equal(response.ai_response, 'resposta REST');
  });
});

describe('additional SSE transport cases', () => {
  it('cancels a parser blocked while waiting for the next chunk', async () => {
    const controller = new AbortController();
    let canceled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(streamController) {
        streamController.enqueue(new TextEncoder().encode(': heartbeat\n\n'));
      },
      pull() {
        return new Promise<void>(() => undefined);
      },
      cancel() {
        canceled = true;
      },
    });
    const iterator = parseSseStream(stream, controller.signal);
    const pendingRead = iterator.next();
    await new Promise((resolve) => setTimeout(resolve, 0));
    controller.abort();

    await assert.rejects(pendingRead, { name: 'AbortError' });
    assert.equal(canceled, true);
  });

  it('rejects a 202 envelope for a different connection and deletes the opened channel', async () => {
    const calls: { method: string; url: string }[] = [];
    const fetcher: typeof fetch = async (input, init) => {
      const method = init?.method ?? 'GET';
      const url = String(input);
      calls.push({ method, url });
      if (method === 'GET') {
        return new Response(
          streamFrom(
            encodedChunks(
              eventFrame('connection.opened', { connectionId: 'sse-real' }),
            ),
          ),
          { status: 200 },
        );
      }
      if (method === 'POST') {
        return Response.json(
          {
            success: true,
            data: {
              connectionId: 'sse-other',
              request_id: request.request_id,
            },
          },
          { status: 202 },
        );
      }
      return Response.json({ success: true });
    };
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher,
    });

    await assert.rejects(
      source.sendMessageStreaming(request, () => undefined),
      (error: unknown) => error instanceof RestApiError && error.status === 202,
    );
    assert.match(calls[1].url, /\/api\/chat\/stream\/sse-real\/message$/);
    assert.equal(
      calls[2].url,
      'http://localhost:3000/api/chat/stream/sse-real',
    );
    assert.equal(calls[2].method, 'DELETE');
  });

  it('requires the backend acceptance status to be exactly 202', async () => {
    const fetcher: typeof fetch = async (_input, init) => {
      if (init?.method === 'GET') {
        return new Response(
          streamFrom(
            encodedChunks(
              eventFrame('connection.opened', { connectionId: 'sse-status' }),
            ),
          ),
          { status: 200 },
        );
      }
      if (init?.method === 'POST') {
        return Response.json(
          {
            success: true,
            data: {
              connectionId: 'sse-status',
              request_id: request.request_id,
            },
          },
          { status: 200 },
        );
      }
      return Response.json({ success: true });
    };
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher,
    });

    await assert.rejects(
      source.sendMessageStreaming(request, () => undefined),
      (error: unknown) => error instanceof RestApiError && error.status === 200,
    );
  });

  it('keeps partial assistant text when the server disconnects without a terminal event', async () => {
    const assistantId = `${request.message_id}-ai`;
    let messages: ChatMessage[] = [
      {
        message_id: request.message_id,
        content: request.message,
        author: 'user',
      },
    ];
    let receivedTerminal = false;
    const frames = [
      eventFrame('connection.opened', { connectionId: 'sse-disconnect' }),
      messageEvent('conversation-partial', 'message.started', {
        state: 'streaming',
      }),
      messageEvent('conversation-partial', 'message.delta', {
        delta: 'first ',
      }),
      messageEvent('conversation-partial', 'message.delta', {
        delta: 'second',
      }),
    ].join('');
    const fetcher: typeof fetch = async (_input, init) => {
      if (init?.method === 'GET') {
        return new Response(streamFrom(encodedChunks(frames)), { status: 200 });
      }
      if (init?.method === 'POST') {
        return Response.json(
          {
            success: true,
            data: {
              connectionId: 'sse-disconnect',
              request_id: request.request_id,
            },
          },
          { status: 202 },
        );
      }
      return Response.json({ success: true });
    };
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher,
    });

    await assert.rejects(
      source.sendMessageStreaming(request, (event) => {
        if (event.event === 'message.started') {
          messages = ensureAssistantMessage(messages, assistantId);
        } else if (event.event === 'message.delta') {
          messages = appendAssistantDelta(
            messages,
            assistantId,
            event.data.delta,
          );
        } else if (
          event.event === 'message.completed' ||
          event.event === 'message.error'
        ) {
          receivedTerminal = true;
        }
      }),
      SseProtocolError,
    );

    assert.equal(receivedTerminal, false);
    assert.equal(messages.length, 2);
    assert.equal(messages[1].content, 'first second');
    messages = markAssistantMessageIncomplete(messages, assistantId);
    assert.equal(messages[1].incomplete, true);
  });

  it('ignora eventos desconhecidos e continua processando os eventos do contrato', async () => {
    const conversationId = 'conversation-unknown-event';
    const frames = [
      eventFrame('connection.opened', { connectionId: 'sse-unknown' }),
      eventFrame('server.heartbeat', 'not-json-and-not-a-chat-event'),
      messageEvent(conversationId, 'message.started', { state: 'streaming' }),
      messageEvent(conversationId, 'message.delta', { delta: 'ok' }),
      messageEvent(conversationId, 'message.completed', {
        state: 'success',
        suggestions: [],
        config: {
          language: 'pt-BR',
          tone: 'neutral',
          response_length: 'standard',
        },
      }),
    ].join('');
    const fetcher: typeof fetch = async (_input, init) => {
      if (init?.method === 'GET') {
        return new Response(streamFrom(encodedChunks(frames)), { status: 200 });
      }
      if (init?.method === 'POST') {
        return Response.json(
          {
            success: true,
            data: {
              connectionId: 'sse-unknown',
              request_id: request.request_id,
            },
          },
          { status: 202 },
        );
      }
      return Response.json({ success: true });
    };
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher,
    });
    const received: string[] = [];

    const response = await source.sendMessageStreaming(request, (event) => {
      received.push(event.event);
    });

    assert.deepEqual(received, [
      'message.started',
      'message.delta',
      'message.completed',
    ]);
    assert.equal(response.ai_response, 'ok');
  });

  it('rejeita payload JSON malformado em evento conhecido e fecha o canal', async () => {
    let closed = false;
    const frames = [
      eventFrame('connection.opened', { connectionId: 'sse-malformed' }),
      'event: message.started\ndata: {payload-inválido}\n\n',
    ].join('');
    const fetcher: typeof fetch = async (_input, init) => {
      if (init?.method === 'GET') {
        return new Response(streamFrom(encodedChunks(frames)), { status: 200 });
      }
      if (init?.method === 'POST') {
        return Response.json(
          {
            success: true,
            data: {
              connectionId: 'sse-malformed',
              request_id: request.request_id,
            },
          },
          { status: 202 },
        );
      }
      closed = true;
      return Response.json({ success: true });
    };
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher,
    });

    await assert.rejects(
      source.sendMessageStreaming(request, () => undefined),
      SseProtocolError,
    );
    assert.equal(closed, true);
  });

  it('preserva quebra de linha, formato e HTML recebido como texto literal', async () => {
    const content = 'linha 1\n%s <script>alert("x")</script>';
    const conversationId = 'conversation-text-only';
    const frames = [
      eventFrame('connection.opened', { connectionId: 'sse-text-only' }),
      messageEvent(conversationId, 'message.started', { state: 'streaming' }),
      messageEvent(conversationId, 'message.delta', { delta: content }),
      messageEvent(conversationId, 'message.completed', {
        state: 'success',
        suggestions: [],
        config: {
          language: 'pt-BR',
          tone: 'neutral',
          response_length: 'standard',
        },
      }),
    ].join('');
    const fetcher: typeof fetch = async (_input, init) => {
      if (init?.method === 'GET') {
        return new Response(streamFrom(encodedChunks(frames, 2)), {
          status: 200,
        });
      }
      if (init?.method === 'POST') {
        return Response.json(
          {
            success: true,
            data: {
              connectionId: 'sse-text-only',
              request_id: request.request_id,
            },
          },
          { status: 202 },
        );
      }
      return Response.json({ success: true });
    };
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher,
    });
    let messages = ensureAssistantMessage([], `${request.message_id}-ai`);

    const response = await source.sendMessageStreaming(request, (event) => {
      if (event.event === 'message.delta') {
        messages = appendAssistantDelta(
          messages,
          `${request.message_id}-ai`,
          event.data.delta,
        );
      }
    });
    const component = await readFile(
      new URL('../src/interface/messages/MessageItem.tsx', import.meta.url),
      'utf8',
    );

    assert.equal(response.ai_response, content);
    assert.equal(messages[0].content, content);
    assert.match(component, /\{content\}/);
    assert.doesNotMatch(component, /dangerouslySetInnerHTML/);
  });
});
