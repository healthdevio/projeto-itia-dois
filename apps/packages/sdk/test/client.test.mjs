import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChatOmniaClient, ChatOmniaError } from '../dist/index.js';

const view = {
  id: 'conversation-1',
  state: 'idle',
  messages: [],
  active_conversation: {
    id: 'conversation-1',
    state: 'idle',
    messages: [],
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  },
  history: [],
};

test('consumer initializes one client and reads current conversation through the API contract', async () => {
  const calls = [];
  const client = new ChatOmniaClient({
    baseUrl: 'https://api.example.test/',
    headers: { 'X-Consumer-Context': 'host-app' },
    fetch: async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ success: true, data: view }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  assert.deepEqual(await client.getCurrentConversation(), view);
  assert.equal(
    calls[0].url,
    'https://api.example.test/api/conversations/current',
  );
  assert.equal(calls[0].init.headers.get('X-Consumer-Context'), 'host-app');
});

test('sendMessage serializes the existing ChatRequest contract and propagates cancellation', async () => {
  let call;
  const client = new ChatOmniaClient({
    baseUrl: 'https://api.example.test',
    fetch: async (url, init) => {
      call = { url, init };
      return new Response(
        JSON.stringify({ success: true, data: { request_id: 'req-1' } }),
      );
    },
  });
  const request = {
    request_id: 'req-1',
    message_id: 'msg-1',
    message: 'Oi',
    origin: 'host',
  };
  const controller = new AbortController();
  await client.sendMessage(request, controller.signal);
  assert.equal(call.url, 'https://api.example.test/api/messages');
  assert.equal(call.init.method, 'POST');
  assert.deepEqual(JSON.parse(call.init.body), request);
  assert.equal(call.init.signal, controller.signal);
});

test('configuration, HTTP and malformed-response failures remain errors', async () => {
  assert.throws(
    () => new ChatOmniaClient({ baseUrl: '/relative' }),
    (error) =>
      error instanceof ChatOmniaError && error.code === 'CONFIGURATION',
  );
  const forbidden = new ChatOmniaClient({
    baseUrl: 'https://api.example.test',
    fetch: async () =>
      new Response(JSON.stringify({ success: false, error: 'Acesso negado' }), {
        status: 403,
      }),
  });
  await assert.rejects(forbidden.getActiveConversation(), {
    code: 'AUTHENTICATION',
    status: 403,
  });

  const invalid = new ChatOmniaClient({
    baseUrl: 'https://api.example.test',
    fetch: async () =>
      new Response(
        JSON.stringify({ success: false, error: 'Contrato inválido' }),
        {
          status: 400,
        },
      ),
  });
  await assert.rejects(invalid.getActiveConversation(), {
    code: 'VALIDATION',
    status: 400,
  });

  const malformed = new ChatOmniaClient({
    baseUrl: 'https://api.example.test',
    fetch: async () => new Response('not json'),
  });
  await assert.rejects(malformed.getActiveConversation(), {
    code: 'INVALID_RESPONSE',
  });
});

test('network errors are not converted into success responses', async () => {
  const client = new ChatOmniaClient({
    baseUrl: 'https://api.example.test',
    fetch: async () => {
      throw new TypeError('offline');
    },
  });
  await assert.rejects(client.getActiveConversation(), { code: 'NETWORK' });
});

test('an aborted request is reported with the cancellation error code', async () => {
  const controller = new AbortController();
  controller.abort();
  const client = new ChatOmniaClient({
    baseUrl: 'https://api.example.test',
    fetch: async (_url, init) => {
      assert.equal(init.signal, controller.signal);
      throw new DOMException('Aborted', 'AbortError');
    },
  });
  await assert.rejects(client.getActiveConversation(controller.signal), {
    code: 'CANCELED',
  });
});
