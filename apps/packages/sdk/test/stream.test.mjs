import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChatOmniaClient, ChatOmniaError } from '../dist/client/index.js';

const request = {
  request_id: 'request-1',
  message_id: 'message-1',
  message: 'Oi',
  origin: 'host',
};
const config = {
  language: 'pt-BR',
  tone: 'neutral',
  response_length: 'standard',
};

function streamResponse(events) {
  const body = events
    .map(
      ({ event, data }) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
    )
    .join('');
  return new Response(body, {
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  });
}

function messageEvent(event, overrides = {}) {
  const data = {
    request_id: 'request-1',
    conversation_id: 'conversation-1',
    message_id: 'message-1',
    ...(event === 'message.started' && { state: 'streaming' }),
    ...(event === 'message.delta' && { delta: 'parte' }),
    ...(event === 'message.completed' && {
      state: 'success',
      suggestions: [],
      config,
    }),
    ...(event === 'message.error' && { state: 'error', error: 'falhou' }),
    ...overrides,
  };
  return { event, data };
}

function createStreamClient(events) {
  return new ChatOmniaClient({
    baseUrl: 'https://api.example.test',
    fetch: async (_url, init) => {
      if (init.method === 'POST') {
        return new Response(
          JSON.stringify({
            success: true,
            data: { connectionId: 'sse-1', request_id: 'request-1' },
          }),
          { status: 202 },
        );
      }
      if (init.method === 'DELETE') return new Response('{}');
      return streamResponse([
        {
          event: 'connection.opened',
          data: { connectionId: 'sse-1', requestId: 'request-1' },
        },
        ...events,
      ]);
    },
  });
}

test('opens, posts, consumes correlated events progressively, and ignores events after completion', async () => {
  const calls = [];
  const events = [
    {
      event: 'connection.opened',
      data: { connectionId: 'sse-1', requestId: 'request-1' },
    },
    {
      event: 'message.started',
      data: {
        request_id: 'request-1',
        conversation_id: 'conversation-1',
        message_id: 'message-1',
        state: 'streaming',
      },
    },
    {
      event: 'message.delta',
      data: {
        request_id: 'request-1',
        conversation_id: 'conversation-1',
        message_id: 'message-1',
        delta: 'Olá',
      },
    },
    {
      event: 'message.delta',
      data: {
        request_id: 'request-1',
        conversation_id: 'conversation-1',
        message_id: 'message-1',
        delta: '!',
      },
    },
    {
      event: 'message.completed',
      data: {
        request_id: 'request-1',
        conversation_id: 'conversation-1',
        message_id: 'message-1',
        state: 'success',
        suggestions: [],
        config,
      },
    },
    messageEvent('message.delta', { delta: 'ignored' }),
    messageEvent('message.error', { state: 'error', error: 'ignored' }),
  ];
  const client = new ChatOmniaClient({
    baseUrl: 'https://api.example.test',
    fetch: async (url, init) => {
      calls.push({ url, init });
      if (init.method === 'POST') {
        return new Response(
          JSON.stringify({
            success: true,
            data: { connectionId: 'sse-1', request_id: 'request-1' },
          }),
          { status: 202 },
        );
      }
      if (init.method === 'DELETE')
        return new Response(
          JSON.stringify({ success: true, data: { connectionId: 'sse-1' } }),
        );
      return streamResponse(events);
    },
  });
  const received = [];
  const result = await client.streamMessage(request, {
    onEvent: (event) => received.push(event.event),
  });
  assert.equal(result.ai_response, 'Olá!');
  assert.equal(result.state, 'success');
  assert.deepEqual(received, [
    'message.started',
    'message.delta',
    'message.delta',
    'message.completed',
  ]);
  assert.match(calls[0].url, /\/api\/chat\/stream$/);
  assert.equal(calls[0].init.headers.get('Accept'), 'text/event-stream');
  assert.match(calls[1].url, /\/api\/chat\/stream\/sse-1\/message$/);
  assert.equal(calls[1].init.method, 'POST');
  assert.deepEqual(JSON.parse(calls[1].init.body), request);
  assert.match(calls[2].url, /\/api\/chat\/stream\/sse-1$/);
  assert.equal(calls[2].init.method, 'DELETE');
});

test('rejects malformed, miscorrelated and terminal error events while cleaning up', async (t) => {
  for (const [name, terminal] of [
    ['malformed JSON', 'event: message.started\ndata: {bad}\n\n'],
    [
      'correlation mismatch',
      `event: message.started\ndata: ${JSON.stringify({ request_id: 'other', conversation_id: 'c-1', message_id: 'm-1', state: 'streaming' })}\n\n`,
    ],
    [
      'invalid completion shape',
      `event: message.started\ndata: ${JSON.stringify({ request_id: 'request-1', conversation_id: 'c-1', message_id: 'm-1', state: 'streaming' })}\n\nevent: message.completed\ndata: ${JSON.stringify({ request_id: 'request-1', conversation_id: 'c-1', message_id: 'm-1', state: 'success', suggestions: [], config: {} })}\n\n`,
    ],
    [
      'terminal backend error',
      `event: message.started\ndata: ${JSON.stringify({ request_id: 'request-1', conversation_id: 'c-1', message_id: 'm-1', state: 'streaming' })}\n\nevent: message.error\ndata: ${JSON.stringify({ request_id: 'request-1', conversation_id: 'c-1', message_id: 'm-1', state: 'error', error: 'falhou' })}\n\n${`event: message.delta\ndata: ${JSON.stringify({ request_id: 'request-1', conversation_id: 'c-1', message_id: 'm-1', delta: 'ignored' })}\n\n`}`,
    ],
  ]) {
    await t.test(name, async () => {
      let deleted = false;
      const received = [];
      const client = new ChatOmniaClient({
        baseUrl: 'https://api.example.test',
        fetch: async (_url, init) => {
          if (init.method === 'POST')
            return new Response(
              JSON.stringify({
                success: true,
                data: { connectionId: 'sse-1', request_id: 'request-1' },
              }),
              { status: 202 },
            );
          if (init.method === 'DELETE') {
            deleted = true;
            return new Response('{}');
          }
          const prefix =
            'event: connection.opened\ndata: {"connectionId":"sse-1"}\n\n';
          const suffix = typeof terminal === 'string' ? terminal : '';
          return new Response(prefix + suffix, {
            headers: { 'Content-Type': 'text/event-stream' },
          });
        },
      });
      await assert.rejects(
        client.streamMessage(request, {
          onEvent: (event) => received.push(event.event),
        }),
        name === 'terminal backend error'
          ? (error) =>
              error instanceof ChatOmniaError && error.code === 'STREAM'
          : ChatOmniaError,
      );
      assert.equal(deleted, true);
      if (name === 'terminal backend error') {
        assert.deepEqual(received, ['message.started', 'message.error']);
      }
    });
  }
});

test('rejects out-of-order message events with INVALID_RESPONSE', async (t) => {
  const started = messageEvent('message.started');
  for (const [name, events] of [
    ['duplicate started', [started, started]],
    ['delta before started', [messageEvent('message.delta')]],
    ['completed before started', [messageEvent('message.completed')]],
    ['error before started', [messageEvent('message.error')]],
  ]) {
    await t.test(name, async () => {
      const client = createStreamClient(events);
      await assert.rejects(client.streamMessage(request), {
        code: 'INVALID_RESPONSE',
      });
    });
  }
});

test('notifies once per valid event in order and concatenates deltas', async () => {
  const client = createStreamClient([
    messageEvent('message.started'),
    messageEvent('message.delta', { delta: 'Ola' }),
    messageEvent('message.delta', { delta: '!' }),
    messageEvent('message.completed'),
  ]);
  const received = [];
  const result = await client.streamMessage(request, {
    onEvent: ({ event }) => received.push(event),
  });
  assert.equal(result.ai_response, 'Ola!');
  assert.deepEqual(received, [
    'message.started',
    'message.delta',
    'message.delta',
    'message.completed',
  ]);
});

test('notifies once for message.error before throwing and ignores later events', async () => {
  const client = createStreamClient([
    messageEvent('message.started'),
    messageEvent('message.error'),
    messageEvent('message.delta'),
  ]);
  const received = [];
  await assert.rejects(
    client.streamMessage(request, {
      onEvent: ({ event }) => received.push(event),
    }),
    (error) => error instanceof ChatOmniaError && error.code === 'STREAM',
  );
  assert.deepEqual(received, ['message.started', 'message.error']);
});

test('ignores unknown events and reports a stream that ends without completion', async () => {
  const client = createStreamClient([
    { event: 'message.future', data: { secret: 'not logged' } },
    messageEvent('message.started'),
    messageEvent('message.delta', { delta: 'partial' }),
  ]);
  await assert.rejects(client.streamMessage(request), { code: 'STREAM' });
});

test('propagates AbortSignal through SSE requests and closes the connection after cancellation', async () => {
  const controller = new AbortController();
  let deleted = false;
  const client = new ChatOmniaClient({
    baseUrl: 'https://api.example.test',
    fetch: async (url, init) => {
      if (init.method === 'DELETE') {
        deleted = true;
        return new Response('{}');
      }
      assert.equal(init.signal, controller.signal);
      if (init.method === 'POST') {
        controller.abort();
        return new Response(
          JSON.stringify({
            success: true,
            data: { connectionId: 'sse-1', request_id: 'request-1' },
          }),
          { status: 202 },
        );
      }
      return streamResponse([
        { event: 'connection.opened', data: { connectionId: 'sse-1' } },
      ]);
    },
  });
  await assert.rejects(
    client.streamMessage(request, { signal: controller.signal }),
    { code: 'CANCELED' },
  );
  assert.equal(deleted, true);
});
