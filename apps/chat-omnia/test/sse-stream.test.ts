import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ChatRequest } from '../src/types/chat-contracts';
import {
  createRestChatDataSource,
  RestApiError,
  SseProtocolError,
} from '../src/transport/rest/restChatDataSource';
import { parseSseStream } from '../src/transport/sse/sse-parser';

const request: ChatRequest = {
  request_id: 'req-front-test',
  message_id: 'msg-front-test',
  message: 'pergunta',
  origin: 'frontend',
};

function streamFrom(chunks: string[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

describe('parser SSE do Chat Omnia', () => {
  it('recompõe eventos divididos e múltiplos eventos, preservando Unicode', async () => {
    const source = [
      ': keep-alive\r\n\r',
      '\nevent: message.delta\r\ndata: {"delta":"OlÃ¡ 🌍"}\r\n\r\n',
      'event: message.completed\ndata: {"ok":true}\n\n',
    ];
    const events = [];
    for await (const event of parseSseStream(streamFrom(source)))
      events.push(event);

    assert.deepEqual(events, [
      { event: 'message.delta', data: '{"delta":"OlÃ¡ 🌍"}' },
      { event: 'message.completed', data: '{"ok":true}' },
    ]);
  });

  it('não despacha um evento incompleto no fim do fluxo', async () => {
    const events = [];
    for await (const event of parseSseStream(
      streamFrom(['event: message.delta\ndata: parcial']),
    )) {
      events.push(event);
    }
    assert.deepEqual(events, []);
  });
});

describe('ChatDataSource SSE', () => {
  it('abre SSE, envia POST após connection.opened, acumula deltas e fecha a conexão', async () => {
    const frames = [
      `event: connection.opened\ndata: ${JSON.stringify({ connectionId: 'sse-test', requestId: request.request_id })}\n\n`,
      `event: message.started\ndata: ${JSON.stringify({ request_id: request.request_id, conversation_id: 'conv-test', message_id: request.message_id, state: 'streaming' })}\n\n`,
      `event: message.delta\ndata: ${JSON.stringify({ request_id: request.request_id, conversation_id: 'conv-test', message_id: request.message_id, delta: 'parte 1 ' })}\n\n`,
      `event: message.delta\ndata: ${JSON.stringify({ request_id: request.request_id, conversation_id: 'conv-test', message_id: request.message_id, delta: 'parte 2' })}\n\n`,
      `event: message.completed\ndata: ${JSON.stringify({ request_id: request.request_id, conversation_id: 'conv-test', message_id: request.message_id, state: 'success', suggestions: [], config: { language: 'pt-BR', tone: 'neutral', response_length: 'standard' } })}\n\n`,
    ];
    const calls: { url: string; method: string; headers: Headers }[] = [];
    const fetcher: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method, headers: new Headers(init?.headers) });
      if (method === 'GET') {
        const joined = frames.join('');
        return new Response(
          streamFrom([joined.slice(0, 37), joined.slice(37)]),
          {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          },
        );
      }
      if (method === 'POST') {
        return Response.json(
          {
            success: true,
            data: { connectionId: 'sse-test', request_id: request.request_id },
          },
          { status: 202 },
        );
      }
      return Response.json({
        success: true,
        data: { connectionId: 'sse-test' },
      });
    };
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000/',
      fetcher,
    });
    const received: string[] = [];
    const result = await source.sendMessageStreaming(request, (event) => {
      received.push(event.event);
    });

    assert.deepEqual(received, [
      'message.started',
      'message.delta',
      'message.delta',
      'message.completed',
    ]);
    assert.equal(result.ai_response, 'parte 1 parte 2');
    assert.equal(result.conversation_id, 'conv-test');
    assert.deepEqual(
      calls.map(({ method }) => method),
      ['GET', 'POST', 'DELETE'],
    );
    assert.equal(calls[0].headers.get('X-Request-Id'), request.request_id);
    assert.equal(calls[1].headers.get('Content-Type'), 'application/json');
    assert.equal(calls[1].headers.has('Authorization'), false);
  });

  it('reporta eventos sem início válido e ainda solicita o fechamento da conexão', async () => {
    let closed = false;
    const fetcher: typeof fetch = async (_input, init) => {
      if (init?.method === 'GET') {
        const invalid = `event: connection.opened\ndata: ${JSON.stringify({ connectionId: 'sse-invalid' })}\n\nevent: message.delta\ndata: ${JSON.stringify({ request_id: request.request_id, conversation_id: 'conv-test', message_id: request.message_id, delta: 'fora de ordem' })}\n\n`;
        return new Response(streamFrom([invalid]), { status: 200 });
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

  it('propaga erro de negócio e encerra o canal sem tratá-lo como sucesso', async () => {
    let closed = false;
    const frames = [
      `event: connection.opened\ndata: ${JSON.stringify({ connectionId: 'sse-error' })}\n\n`,
      `event: message.started\ndata: ${JSON.stringify({ request_id: request.request_id, conversation_id: 'conv-error', message_id: request.message_id, state: 'streaming' })}\n\n`,
      `event: message.error\ndata: ${JSON.stringify({ request_id: request.request_id, conversation_id: 'conv-error', message_id: request.message_id, state: 'error', error: 'Erro ao processar mensagem' })}\n\n`,
    ];
    const fetcher: typeof fetch = async (_input, init) => {
      if (init?.method === 'GET')
        return new Response(streamFrom([frames.join('')]), { status: 200 });
      if (init?.method === 'POST')
        return Response.json(
          {
            success: true,
            data: { connectionId: 'sse-error', request_id: request.request_id },
          },
          { status: 202 },
        );
      closed = true;
      return Response.json({ success: true });
    };
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher,
    });
    const received: string[] = [];

    await assert.rejects(
      source.sendMessageStreaming(request, (event) =>
        received.push(event.event),
      ),
      /Erro ao processar mensagem/,
    );
    assert.deepEqual(received, ['message.started', 'message.error']);
    assert.equal(closed, true);
  });

  it('interrompe deltas após cancelamento e fecha o canal SSE', async () => {
    let closed = false;
    const controller = new AbortController();
    const frames = [
      `event: connection.opened\ndata: ${JSON.stringify({ connectionId: 'sse-abort' })}\n\n`,
      `event: message.started\ndata: ${JSON.stringify({ request_id: request.request_id, conversation_id: 'conv-abort', message_id: request.message_id, state: 'streaming' })}\n\n`,
      `event: message.delta\ndata: ${JSON.stringify({ request_id: request.request_id, conversation_id: 'conv-abort', message_id: request.message_id, delta: 'parcial' })}\n\n`,
      `event: message.completed\ndata: ${JSON.stringify({ request_id: request.request_id, conversation_id: 'conv-abort', message_id: request.message_id, state: 'success', suggestions: [], config: { language: 'pt-BR', tone: 'neutral', response_length: 'standard' } })}\n\n`,
    ];
    const fetcher: typeof fetch = async (_input, init) => {
      if (init?.method === 'GET')
        return new Response(streamFrom([frames.join('')]), { status: 200 });
      if (init?.method === 'POST')
        return Response.json(
          {
            success: true,
            data: { connectionId: 'sse-abort', request_id: request.request_id },
          },
          { status: 202 },
        );
      closed = true;
      return Response.json({ success: true });
    };
    const source = createRestChatDataSource({
      baseUrl: 'http://localhost:3000',
      fetcher,
    });
    const received: string[] = [];

    await assert.rejects(
      source.sendMessageStreaming(
        request,
        (event) => {
          received.push(event.event);
          if (event.event === 'message.delta') controller.abort();
        },
        controller.signal,
      ),
      { name: 'AbortError' },
    );
    assert.deepEqual(received, ['message.started', 'message.delta']);
    assert.equal(closed, true);
  });

  it('trata rejeição HTTP do POST como erro de transporte e fecha a conexão', async () => {
    let closed = false;
    const fetcher: typeof fetch = async (_input, init) => {
      if (init?.method === 'GET') {
        const opened = `event: connection.opened\ndata: ${JSON.stringify({ connectionId: 'sse-http-error' })}\n\n`;
        return new Response(streamFrom([opened]), { status: 200 });
      }
      if (init?.method === 'POST') {
        return Response.json(
          { success: false, error: 'Solicitação inválida' },
          { status: 400 },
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
      (error: unknown) => error instanceof RestApiError && error.status === 400,
    );
    assert.equal(closed, true);
  });

  it('mantém disponível o envio REST completo já existente', async () => {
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
