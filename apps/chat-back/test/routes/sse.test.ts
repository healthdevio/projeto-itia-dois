import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, afterEach, before, describe, it } from 'node:test';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../../src/app.module.js';
import { SESSION_COOKIE_NAME } from '../../src/middleware/identity.js';
import { DEFAULT_CHAT_CONFIG } from '../../src/models/chat-config.js';
import type { ChatRequest } from '../../src/models/chat-request.js';
import { MessageProcessingService } from '../../src/services/message-processing/index.js';
import { SseBroadcaster } from '../../src/services/sse/broadcaster.js';
import { SseService } from '../../src/services/sse/sse.service.js';

interface OpenSseResult {
  req: http.ClientRequest;
  res: http.IncomingMessage;
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  sessionCookie: string;
  initialFrame: string;
  getBody: () => string;
  waitForEnd: () => Promise<void>;
}

function extractSessionCookie(headers: http.IncomingHttpHeaders): string {
  const setCookie = headers['set-cookie'];
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  assert.ok(raw, 'resposta deve emitir cookie de sessão');
  return raw.split(';')[0];
}

function openSseConnection(
  port: number,
  headers: Record<string, string>,
): Promise<OpenSseResult> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: '/api/chat/stream',
        method: 'GET',
        headers,
      },
      (res) => {
        res.setEncoding('utf8');
        let body = '';
        let resolved = false;
        let ended = false;
        let resolveEnd: (() => void) | undefined;

        const endPromise = new Promise<void>((r) => {
          resolveEnd = r;
        });

        const markEnded = () => {
          if (ended) return;
          ended = true;
          resolveEnd?.();
        };

        res.on('data', (chunk: string) => {
          body += chunk;
          if (!resolved && body.includes('\n\n')) {
            resolved = true;
            resolve({
              req,
              res,
              statusCode: res.statusCode ?? 0,
              headers: res.headers,
              sessionCookie: extractSessionCookie(res.headers),
              initialFrame: body,
              getBody: () => body,
              waitForEnd: () => endPromise,
            });
          }
        });

        res.on('end', markEnded);
        res.on('close', markEnded);
        res.on('error', (error) => {
          markEnded();
          if (!resolved) reject(error);
        });
      },
    );

    req.on('error', (error) => {
      reject(error);
    });

    req.end();
  });
}

async function waitForCondition(
  predicate: () => boolean,
  timeoutMs = 1500,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  assert.fail(`Condição não atingida em ${timeoutMs}ms`);
}

let app: INestApplication;
let port: number;
let broadcaster: SseBroadcaster;
let sseService: SseService;
let failNextMessage = false;

before(async () => {
  const processing = {
    async processMessage(
      _userId: string,
      chatRequest: ChatRequest,
      _tenantId: string | undefined,
      onDelta: (delta: string) => void | Promise<void>,
      _signal: AbortSignal,
      onStarted: (conversationId: string) => void | Promise<void>,
    ) {
      await onStarted('conv-sse-e2e');
      if (failNextMessage) {
        failNextMessage = false;
        throw new Error('provider token=private stack=internal');
      }
      await onDelta('chunk-one\n');
      await onDelta('segunda linha');
      return {
        request_id: chatRequest.request_id,
        conversation_id: 'conv-sse-e2e',
        message_id: chatRequest.message_id,
        ai_response: 'chunk-one\nchunk-two',
        state: 'success' as const,
        suggestions: [],
        config: DEFAULT_CHAT_CONFIG,
      };
    },
    async transitionToError() {},
  } as unknown as MessageProcessingService;
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MessageProcessingService)
    .useValue(processing)
    .compile();
  app = moduleRef.createNestApplication();
  await app.init();
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address() as AddressInfo;
  port = address.port;
  broadcaster = app.get(SseBroadcaster);
  sseService = app.get(SseService);
});

afterEach(() => {
  broadcaster.closeAll();
});

after(async () => {
  await app.close();
});

void describe('SSE · abertura, headers, enquadramento e correlação', () => {
  void it('abre conexão com sessão assinada individual, headers SSE e evento connection.opened', async () => {
    const stream = await openSseConnection(port, {
      'X-Request-Id': 'req-stream-001',
    });

    try {
      assert.equal(stream.statusCode, 200);
      assert.equal(
        stream.headers['content-type'],
        'text/event-stream; charset=utf-8',
      );
      assert.equal(stream.headers['cache-control'], 'no-cache, no-transform');
      assert.equal(stream.headers.connection, 'keep-alive');
      assert.equal(stream.headers['x-accel-buffering'], 'no');
      assert.equal(stream.headers['x-request-id'], 'req-stream-001');
      assert.equal(
        stream.sessionCookie.startsWith(`${SESSION_COOKIE_NAME}=`),
        true,
      );

      assert.match(stream.initialFrame, /^event: connection\.opened\n/);
      const dataMatch = stream.initialFrame.match(/^data: (.+)$/m);
      assert.ok(dataMatch, 'frame inicial deve conter linha data:');

      const payload = JSON.parse(dataMatch[1]) as {
        connectionId: string;
        requestId: string;
      };
      assert.equal(payload.connectionId.startsWith('sse-'), true);
      assert.equal(payload.requestId, 'req-stream-001');
      assert.equal(broadcaster.has(payload.connectionId), true);

      const ownerId = broadcaster.getOwnerId(payload.connectionId);
      assert.ok(ownerId);
      assert.notEqual(ownerId, 'anonymous');
    } finally {
      stream.req.destroy();
      await waitForCondition(() => broadcaster.size === 0);
    }
  });

  void it('percorre POST válido e transmite os eventos serializados pelo canal SSE', async () => {
    const stream = await openSseConnection(port, {});
    const opened = stream.initialFrame.match(/^data: (.+)$/m);
    assert.ok(opened);
    const { connectionId } = JSON.parse(opened[1]) as {
      connectionId: string;
    };

    try {
      const post = await request(app.getHttpServer())
        .post(`/api/chat/stream/${connectionId}/message`)
        .set('Cookie', stream.sessionCookie)
        .send({
          request_id: 'req-e2e-22',
          conversation_id: 'client-conversation',
          message_id: 'msg-e2e-22',
          message: 'pergunta válida',
          origin: 'frontend',
        });
      assert.equal(post.status, 202);
      assert.deepEqual(post.body, {
        success: true,
        data: { connectionId, request_id: 'req-e2e-22' },
      });
      await waitForCondition(() =>
        stream.getBody().includes('event: message.completed\n'),
      );

      const frames = [
        ...stream.getBody().matchAll(/event: ([^\n]+)\ndata: ([^\n]+)\n\n/g),
      ]
        .map(([, event, data]) => ({
          event,
          data: JSON.parse(data) as Record<string, unknown>,
        }))
        .filter(({ event }) => event.startsWith('message.'));
      assert.deepEqual(
        frames.map(({ event }) => event),
        [
          'message.started',
          'message.delta',
          'message.delta',
          'message.completed',
        ],
      );
      for (const { data } of frames) {
        assert.equal(data.request_id, 'req-e2e-22');
        assert.equal(data.conversation_id, 'conv-sse-e2e');
        assert.equal(data.message_id, 'msg-e2e-22');
      }
      assert.equal(frames[1].data.delta, 'chunk-one\n');
      assert.equal(frames[3].data.state, 'success');
    } finally {
      sseService.closeConnection(connectionId);
      await stream.waitForEnd();
      await waitForCondition(() => broadcaster.size === 0);
    }
  });

  void it('emite erro SSE seguro após falha real do processamento controlado', async () => {
    const stream = await openSseConnection(port, {});
    const opened = stream.initialFrame.match(/^data: (.+)$/m);
    assert.ok(opened);
    const { connectionId } = JSON.parse(opened[1]) as {
      connectionId: string;
    };
    failNextMessage = true;

    try {
      const post = await request(app.getHttpServer())
        .post(`/api/chat/stream/${connectionId}/message`)
        .set('Cookie', stream.sessionCookie)
        .send({
          request_id: 'req-error-e2e',
          message_id: 'msg-error-e2e',
          message: 'falhar',
          origin: 'frontend',
        });
      assert.equal(post.status, 202);
      await waitForCondition(() =>
        stream.getBody().includes('event: message.error\n'),
      );
      const frames = [
        ...stream.getBody().matchAll(/event: ([^\n]+)\ndata: ([^\n]+)\n\n/g),
      ]
        .map(([, event, data]) => ({
          event,
          data: JSON.parse(data) as Record<string, unknown>,
        }))
        .filter(({ event }) => event.startsWith('message.'));
      assert.deepEqual(
        frames.map(({ event }) => event),
        ['message.started', 'message.error'],
      );
      assert.equal(frames[1].data.request_id, 'req-error-e2e');
      assert.equal(frames[1].data.conversation_id, 'conv-sse-e2e');
      assert.equal(frames[1].data.message_id, 'msg-error-e2e');
      assert.equal(frames[1].data.error, 'Erro ao processar mensagem');
      assert.doesNotMatch(stream.getBody(), /private|internal/);
    } finally {
      failNextMessage = false;
      sseService.closeConnection(connectionId);
      await stream.waitForEnd();
      await waitForCondition(() => broadcaster.size === 0);
    }
  });

  void it('bloqueia POST e DELETE de outra sessão com 403 Forbidden', async () => {
    const stream = await openSseConnection(port, {});
    const opened = stream.initialFrame.match(/^data: (.+)$/m);
    assert.ok(opened);
    const { connectionId } = JSON.parse(opened[1]) as {
      connectionId: string;
    };

    try {
      const hijackedPost = await request(app.getHttpServer())
        .post(`/api/chat/stream/${connectionId}/message`)
        .send({
          request_id: 'req-hijack',
          message_id: 'msg-hijack',
          message: 'tentativa de outra sessão',
          origin: 'frontend',
        });
      assert.equal(hijackedPost.status, 403);

      const hijackedDelete = await request(app.getHttpServer()).delete(
        `/api/chat/stream/${connectionId}`,
      );
      assert.equal(hijackedDelete.status, 403);
      assert.equal(broadcaster.has(connectionId), true);
    } finally {
      sseService.closeConnection(connectionId);
      await stream.waitForEnd();
      await waitForCondition(() => broadcaster.size === 0);
    }
  });
});

void describe('SSE · encerramento e desconexão', () => {
  void it('encerra conexão via DELETE /api/chat/stream/:connectionId enviando connection.closed e liberando recursos', async () => {
    const stream = await openSseConnection(port, {});

    const dataMatch = stream.initialFrame.match(/^data: (.+)$/m);
    assert.ok(dataMatch);
    const { connectionId } = JSON.parse(dataMatch[1]) as {
      connectionId: string;
    };

    const channel = broadcaster.get(connectionId);
    assert.ok(channel);
    assert.equal(channel.abortSignal.aborted, false);

    const closeRes = await request(app.getHttpServer())
      .delete(`/api/chat/stream/${connectionId}`)
      .set('Cookie', stream.sessionCookie)
      .set('X-Request-Id', 'req-close-1');

    assert.equal(closeRes.status, 200);
    assert.equal(closeRes.headers['x-request-id'], 'req-close-1');
    assert.deepEqual(closeRes.body, {
      success: true,
      data: { connectionId },
    });

    await stream.waitForEnd();

    assert.match(stream.getBody(), /event: connection\.closed\n/);
    assert.equal(channel.abortSignal.aborted, true);
    assert.equal(broadcaster.has(connectionId), false);
    assert.equal(broadcaster.size, 0);
  });

  void it('libera recursos e aciona AbortSignal quando o cliente desconecta abruptamente', async () => {
    const stream = await openSseConnection(port, {});

    const dataMatch = stream.initialFrame.match(/^data: (.+)$/m);
    assert.ok(dataMatch);
    const { connectionId } = JSON.parse(dataMatch[1]) as {
      connectionId: string;
    };

    const channel = broadcaster.get(connectionId);
    assert.ok(channel);

    stream.req.destroy();

    await waitForCondition(() => broadcaster.size === 0);
    assert.equal(channel.abortSignal.aborted, true);
    assert.equal(broadcaster.has(connectionId), false);
  });

  void it('valida ChatRequest (400) e retorna 404 para conexão inexistente', async () => {
    const stream = await openSseConnection(port, {});

    const dataMatch = stream.initialFrame.match(/^data: (.+)$/m);
    assert.ok(dataMatch);
    const { connectionId } = JSON.parse(dataMatch[1]) as {
      connectionId: string;
    };

    try {
      const invalidPost = await request(app.getHttpServer())
        .post(`/api/chat/stream/${connectionId}/message`)
        .set('Cookie', stream.sessionCookie)
        .send({
          message: 'sem campos obrigatórios',
        });
      assert.equal(invalidPost.status, 400);
      assert.equal(invalidPost.body.success, false);

      const notFound = await request(app.getHttpServer())
        .post('/api/chat/stream/sse-inexistente/message')
        .set('Cookie', stream.sessionCookie)
        .send({
          request_id: 'req-2',
          message_id: 'msg-2',
          message: 'Olá',
          origin: 'frontend',
        });
      assert.equal(notFound.status, 404);
      assert.equal(notFound.body.success, false);
    } finally {
      sseService.closeConnection(connectionId);
      await stream.waitForEnd();
      await waitForCondition(() => broadcaster.size === 0);
    }
  });
});
