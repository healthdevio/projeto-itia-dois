import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, afterEach, before, describe, it } from 'node:test';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { SseBroadcaster } from '../../src/services/sse/broadcaster.js';
import { SseService } from '../../src/services/sse/sse.service.js';
import { authorizationHeaders } from '../helpers/identity.js';
import { createTestApp } from '../helpers/nest-app.js';

interface OpenSseResult {
  req: http.ClientRequest;
  res: http.IncomingMessage;
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  initialFrame: string;
  getBody: () => string;
  waitForEnd: () => Promise<void>;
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

before(async () => {
  app = await createTestApp();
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

void describe('SSE · autenticação e autorização', () => {
  void it('responde 401 ao abrir GET /api/chat/stream sem token Bearer', async () => {
    const response = await request(app.getHttpServer()).get('/api/chat/stream');

    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
    assert.match(response.body.error, /Bearer/);
  });

  void it('responde 401 para subject malformado no GET /api/chat/stream', async () => {
    const auth = await authorizationHeaders('usuario invalido');
    const response = await request(app.getHttpServer())
      .get('/api/chat/stream')
      .set('Authorization', auth.Authorization);

    assert.equal(response.status, 401);
  });

  void it('responde 401 no POST /api/chat/stream/:id/message sem token Bearer', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/chat/stream/sse-qualquer/message')
      .send({});

    assert.equal(response.status, 401);
  });
});

void describe('SSE · abertura, headers, enquadramento e correlação', () => {
  void it('abre conexão autenticada com headers SSE, X-Request-Id e evento connection.opened', async () => {
    const auth = await authorizationHeaders('ana', 'tenant-1');
    const stream = await openSseConnection(port, {
      ...auth,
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
      assert.equal(broadcaster.getOwnerId(payload.connectionId), 'ana');
    } finally {
      stream.req.destroy();
      await waitForCondition(() => broadcaster.size === 0);
    }
  });
});

void describe('SSE · encerramento e desconexão', () => {
  void it('encerra conexão via DELETE /api/chat/stream/:connectionId enviando connection.closed e liberando recursos', async () => {
    const auth = await authorizationHeaders('ana', 'tenant-1');
    const stream = await openSseConnection(port, auth);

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
      .set('Authorization', auth.Authorization)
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
    const auth = await authorizationHeaders('carlos');
    const stream = await openSseConnection(port, auth);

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

  void it('bloqueia acesso de outro usuário (403), valida ChatRequest (400) e retorna 404 para conexão inexistente', async () => {
    const authAna = await authorizationHeaders('ana', 'tenant-1');
    const authOutro = await authorizationHeaders('bruno', 'tenant-1');
    const stream = await openSseConnection(port, authAna);

    const dataMatch = stream.initialFrame.match(/^data: (.+)$/m);
    assert.ok(dataMatch);
    const { connectionId } = JSON.parse(dataMatch[1]) as {
      connectionId: string;
    };

    try {
      const forbiddenPost = await request(app.getHttpServer())
        .post(`/api/chat/stream/${connectionId}/message`)
        .set('Authorization', authOutro.Authorization)
        .send({
          request_id: 'req-1',
          message_id: 'msg-1',
          message: 'Olá',
          origin: 'frontend',
        });
      assert.equal(forbiddenPost.status, 403);
      assert.equal(forbiddenPost.body.success, false);

      const forbiddenDelete = await request(app.getHttpServer())
        .delete(`/api/chat/stream/${connectionId}`)
        .set('Authorization', authOutro.Authorization);
      assert.equal(forbiddenDelete.status, 403);

      const invalidBody = await request(app.getHttpServer())
        .post(`/api/chat/stream/${connectionId}/message`)
        .set('Authorization', authAna.Authorization)
        .send({ message: 'sem campos obrigatórios' });
      assert.equal(invalidBody.status, 400);
      assert.equal(invalidBody.body.success, false);

      const notFound = await request(app.getHttpServer())
        .post('/api/chat/stream/sse-inexistente/message')
        .set('Authorization', authAna.Authorization)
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
