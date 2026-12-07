import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Response as ExpressResponse } from 'express';

import {
  SseBroadcaster,
  type SseChannel,
} from '../../../src/services/sse/broadcaster.js';
import { SseResponseChannel } from '../../../src/services/sse/channel.js';
import { SseService } from '../../../src/services/sse/sse.service.js';
import type { MessageProcessingService } from '../../../src/services/message-processing/index.js';
import { DEFAULT_CHAT_CONFIG } from '../../../src/models/chat-config.js';
import type { ChatRequest } from '../../../src/models/chat-request.js';

class FakeChannel implements SseChannel {
  readonly events: { type: string; data: unknown }[] = [];
  closed = false;
  private readonly controller = new AbortController();
  readonly abortSignal = this.controller.signal;
  private userId: string | undefined;

  write(event: { type: string; data: unknown }): boolean {
    if (this.closed) return false;
    this.events.push(event);
    return true;
  }

  close(): void {
    this.closed = true;
    this.controller.abort();
  }

  abort(): void {
    this.closed = true;
    this.controller.abort();
  }

  get ownerId(): string | undefined {
    return this.userId;
  }

  setOwner(userId: string): void {
    this.userId = userId;
  }
}

function buildService(processing?: MessageProcessingService): {
  service: SseService;
  broadcaster: SseBroadcaster;
} {
  const broadcaster = new SseBroadcaster();
  const service = new SseService(
    broadcaster,
    processing ?? ({} as unknown as MessageProcessingService),
  );
  return { service, broadcaster };
}

function createFakeResponse() {
  const listeners = new Map<string, Set<() => void>>();
  let statusCode = 0;
  let headers: Record<string, string> = {};
  let flushed = false;
  let endCount = 0;
  let body = '';

  const response = {
    writableEnded: false,
    writeHead(code: number, hdrs: Record<string, string>) {
      statusCode = code;
      headers = hdrs;
    },
    flushHeaders() {
      flushed = true;
    },
    write(chunk: string) {
      body += chunk;
      return true;
    },
    end() {
      endCount += 1;
      this.writableEnded = true;
    },
    on(event: string, handler: () => void) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(handler);
    },
    off(event: string, handler: () => void) {
      listeners.get(event)?.delete(handler);
    },
    emit(event: string) {
      for (const handler of listeners.get(event) ?? []) {
        handler();
      }
    },
    listenerCount(event: string) {
      return listeners.get(event)?.size ?? 0;
    },
  };

  return {
    response,
    getStatus: () => statusCode,
    getHeaders: () => headers,
    isFlushed: () => flushed,
    getEndCount: () => endCount,
    getBody: () => body,
  };
}

void describe('SseBroadcaster', () => {
  void it('registra e remove conexões', () => {
    const { broadcaster } = buildService();
    const channel = new FakeChannel();
    const id = 'conn-1';

    broadcaster.register(id, channel);
    assert.equal(broadcaster.size, 1);
    assert.equal(broadcaster.has(id), true);

    broadcaster.unregister(id);
    assert.equal(broadcaster.size, 0);
    assert.equal(broadcaster.has(id), false);
    assert.equal(channel.closed, true);
  });

  void it('closeAll encerra todas as conexões', () => {
    const { broadcaster } = buildService();
    const channel1 = new FakeChannel();
    const channel2 = new FakeChannel();
    broadcaster.register('c1', channel1);
    broadcaster.register('c2', channel2);

    broadcaster.closeAll();

    assert.equal(broadcaster.size, 0);
    assert.equal(channel1.closed, true);
    assert.equal(channel2.closed, true);
  });
});

void describe('SseResponseChannel', () => {
  void it('configura headers SSE, faz flush e escreve eventos no formato text/event-stream', () => {
    const fake = createFakeResponse();
    const channel = new SseResponseChannel(
      fake.response as unknown as ExpressResponse,
      { requestId: 'req-sse-1\r\nX-Injected: 1', heartbeatIntervalMs: 0 },
    );

    assert.equal(fake.getStatus(), 200);
    assert.equal(fake.isFlushed(), true);
    assert.equal(
      fake.getHeaders()['Content-Type'],
      'text/event-stream; charset=utf-8',
    );
    assert.equal(fake.getHeaders()['Cache-Control'], 'no-cache, no-transform');
    assert.equal(fake.getHeaders().Connection, 'keep-alive');
    assert.equal(fake.getHeaders()['X-Accel-Buffering'], 'no');
    assert.equal(fake.getHeaders()['X-Request-Id'], 'req-sse-1X-Injected: 1');

    const ok = channel.write({
      id: 'evt-1\ninjected',
      type: 'message.delta\r\nfake',
      data: { conversationId: 'c1', delta: 'olá' },
    });

    assert.equal(ok, true);
    assert.match(fake.getBody(), /^id: evt-1injected\n/);
    assert.match(fake.getBody(), /event: message\.deltafake\n/);
    assert.match(fake.getBody(), /data: \{.*"olá".*\}\n\n$/);

    channel.close();
  });

  void it('fecha de forma idempotente, remove listeners e dispara abortSignal ao encerrar', () => {
    const fake = createFakeResponse();
    const channel = new SseResponseChannel(
      fake.response as unknown as ExpressResponse,
      { heartbeatIntervalMs: 0 },
    );

    assert.equal(fake.response.listenerCount('close'), 1);
    assert.equal(fake.response.listenerCount('error'), 1);

    fake.response.emit('close');
    assert.equal(channel.abortSignal.aborted, true);
    assert.equal(fake.getEndCount(), 1);
    assert.equal(fake.response.listenerCount('close'), 0);
    assert.equal(fake.response.listenerCount('error'), 0);

    channel.close();
    assert.equal(fake.getEndCount(), 1);
    assert.equal(
      channel.write({ type: 'message.delta', data: { delta: 'tarde' } }),
      false,
    );
  });

  void it('emite heartbeat SSE como comentário e interrompe após close', async () => {
    const fake = createFakeResponse();
    const channel = new SseResponseChannel(
      fake.response as unknown as ExpressResponse,
      { heartbeatIntervalMs: 15 },
    );

    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.match(fake.getBody(), /: keep-alive\n\n/);

    channel.close();
    const lengthAfterClose = fake.getBody().length;
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(fake.getBody().length, lengthAfterClose);
  });
});

void describe('SseService', () => {
  void it('abre uma conexão com correlação e notifica connection.opened no próprio canal', () => {
    const { service, broadcaster } = buildService();
    const channel = new FakeChannel();
    const connectionId = service.openConnection(channel, 'user-1', {
      tenantId: 'tenant-a',
      requestId: 'req-123',
    });

    assert.equal(connectionId.startsWith('sse-'), true);
    assert.equal(broadcaster.has(connectionId), true);
    assert.equal(channel.events.length, 1);
    assert.equal(channel.events[0].type, 'connection.opened');
    assert.deepEqual(channel.events[0].data, {
      connectionId,
      requestId: 'req-123',
    });
  });

  void it('valida propriedade de usuário e tenant antes de liberar acesso à conexão', () => {
    const { service } = buildService();
    const channel = new FakeChannel();
    const connectionId = service.openConnection(channel, 'user-1', {
      tenantId: 'tenant-a',
    });

    assert.equal(
      service.assertConnectionAccess(connectionId, 'user-1', 'tenant-a').ok,
      true,
    );
    assert.deepEqual(
      service.assertConnectionAccess(connectionId, 'user-2', 'tenant-a'),
      { ok: false, error: { code: 'CONNECTION_NOT_OWNER' } },
    );
    assert.deepEqual(
      service.assertConnectionAccess(connectionId, 'user-1', 'tenant-b'),
      { ok: false, error: { code: 'CONNECTION_NOT_OWNER' } },
    );
    assert.deepEqual(service.assertConnectionAccess('inexistente', 'user-1'), {
      ok: false,
      error: { code: 'CONNECTION_NOT_FOUND' },
    });
  });

  void it('escreve evento em conexão aberta e retorna false se inexistente', () => {
    const { service } = buildService();
    const ok = service.writeEvent('conexao-inexistente', 'user-1', {
      type: 'message.delta',
      data: { conversationId: 'c1', delta: 'x' },
    });
    assert.equal(ok, false);
  });

  void it('impede que eventos de mensagem contornem a validação e a sequência do stream', () => {
    const { service } = buildService();
    const channel = new FakeChannel();
    const connectionId = service.openConnection(channel, 'user-1');

    const ok = service.writeEvent(connectionId, 'user-1', {
      type: 'message.delta',
      data: { delta: 'sem correlação' },
    });

    assert.equal(ok, false);
    assert.deepEqual(
      channel.events.map((event) => event.type),
      ['connection.opened'],
    );
    service.closeConnection(connectionId);
  });

  void it('emite início, múltiplos deltas e conclusão validados na ordem e com a mesma correlação', async () => {
    const processing = {
      async processMessage(
        _userId: string,
        _request: ChatRequest,
        _tenantId: string | undefined,
        onDelta: (delta: string) => void,
      ) {
        onDelta('Olá 🌍\n');
        onDelta('segunda linha');
        return {
          request_id: 'req-22',
          conversation_id: 'conv-22',
          message_id: 'msg-22',
          ai_response: 'Olá 🌍\nsegunda linha',
          state: 'success' as const,
          suggestions: [],
          config: DEFAULT_CHAT_CONFIG,
        };
      },
    } as unknown as MessageProcessingService;
    const { service } = buildService(processing);
    const fakeResponse = createFakeResponse();
    const channel = new SseResponseChannel(
      fakeResponse.response as unknown as ExpressResponse,
      { heartbeatIntervalMs: 0 },
    );
    const connectionId = service.openConnection(channel, 'user-1');
    service.setGetConversationId(async () => 'conv-22');

    await service.streamMessage(
      'user-1',
      {
        request_id: 'req-22',
        message_id: 'msg-22',
        message: 'pergunta',
        origin: 'frontend',
      },
      connectionId,
    );

    const events = [
      ...fakeResponse
        .getBody()
        .matchAll(/event: ([^\n]+)\ndata: ([^\n]+)\n\n/g),
    ]
      .map(([, type, data]) => ({
        type,
        data: JSON.parse(data) as Record<string, string>,
      }))
      .filter((event) => event.type.startsWith('message.'));
    assert.deepEqual(
      events.map((event) => event.type),
      [
        'message.started',
        'message.delta',
        'message.delta',
        'message.completed',
      ],
    );
    for (const event of events) {
      assert.equal((event.data as { request_id: string }).request_id, 'req-22');
      assert.equal(
        (event.data as { conversation_id: string }).conversation_id,
        'conv-22',
      );
      assert.equal((event.data as { message_id: string }).message_id, 'msg-22');
    }
    assert.equal((events[1].data as { delta: string }).delta, 'Olá 🌍\n');
    service.closeConnection(connectionId);
  });

  void it('emite erro público seguro e não expõe a exceção interna', async () => {
    const processing = {
      async processMessage() {
        throw new Error('token=secret stack at internal.ts:42');
      },
      async transitionToError() {},
    } as unknown as MessageProcessingService;
    const { service } = buildService(processing);
    const channel = new FakeChannel();
    const connectionId = service.openConnection(channel, 'user-1');
    service.setGetConversationId(async () => 'conv-safe');

    await assert.rejects(
      service.streamMessage(
        'user-1',
        {
          request_id: 'req-safe',
          message_id: 'msg-safe',
          message: 'pergunta',
          origin: 'frontend',
        },
        connectionId,
      ),
    );

    const events = channel.events.filter((event) =>
      event.type.startsWith('message.'),
    );
    assert.deepEqual(
      events.map((event) => event.type),
      ['message.started', 'message.error'],
    );
    const serialized = JSON.stringify(events[1]);
    assert.match(serialized, /Erro ao processar mensagem/);
    assert.doesNotMatch(serialized, /secret|internal\.ts|stack/);
    service.closeConnection(connectionId);
  });

  void it('fecha uma conexão aberta, escreve connection.closed e libera no broadcaster', () => {
    const { service, broadcaster } = buildService();
    const channel = new FakeChannel();
    const connectionId = service.openConnection(channel, 'user-1');

    const closed = service.closeConnection(connectionId);
    assert.equal(closed, true);
    assert.equal(channel.closed, true);
    assert.equal(broadcaster.has(connectionId), false);
    const last = channel.events[channel.events.length - 1];
    assert.equal(last.type, 'connection.closed');

    assert.equal(service.closeConnection(connectionId), false);
  });

  void it('onModuleDestroy encerra todas as conexões ativas', () => {
    const { service, broadcaster } = buildService();
    const channel = new FakeChannel();
    service.openConnection(channel, 'user-1');

    service.onModuleDestroy();

    assert.equal(broadcaster.size, 0);
    assert.equal(channel.closed, true);
  });
});
