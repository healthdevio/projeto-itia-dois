import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { createTestApp } from '../helpers/nest-app.js';

// Identidade e validação de corpo, sem tocar o banco. O caminho de sucesso
// fica para o smoke test (`npm run smoke`).
let app: INestApplication;

before(async () => {
  app = await createTestApp();
});

after(async () => {
  await app.close();
});

type Method = 'get' | 'post' | 'delete';

interface SendOptions {
  method?: Method;
  body?: string;
  headers?: Record<string, string>;
}

async function send(path: string, init: SendOptions = {}) {
  const { method = 'get', body, headers = {} } = init;
  let callback = request(app.getHttpServer())
    [method](path)
    .set('Content-Type', 'application/json');

  for (const [name, value] of Object.entries(headers)) {
    callback = callback.set(name, value);
  }

  return body === undefined ? callback : callback.send(body);
}

void describe('rotas públicas temporariamente, sem autenticação', () => {
  const rotas: [Method, string][] = [
    ['get', '/api/suggestions'],
    ['post', '/api/suggestions'],
    ['delete', '/api/suggestions'],
    ['get', '/api/conversations/current'],
    ['get', '/api/conversations/active'],
    ['post', '/api/conversations/rotate'],
  ];

  for (const [method, path] of rotas) {
    void it(`${method.toUpperCase()} ${path} não exige token Bearer`, async () => {
      const response = await send(path, {
        method,
        ...(method === 'post' ? { body: JSON.stringify({ text: 'abc' }) } : {}),
      });
      assert.notEqual(response.status, 401);
    });
  }
});

void describe('POST /api/suggestions · corpo', () => {
  void it('responde 400 para JSON inválido', async () => {
    const response = await send('/api/suggestions', {
      method: 'post',
      body: '{ nao é json',
    });

    assert.equal(response.status, 400);
  });

  void it('responde 400 para corpo sem suggestions nem text', async () => {
    const response = await send('/api/suggestions', {
      method: 'post',
      body: JSON.stringify({}),
    });

    assert.equal(response.status, 400);
    assert.match(response.body.error, /obrigatório/i);
  });

  void it('responde 400 para lista vazia', async () => {
    const response = await send('/api/suggestions', {
      method: 'post',
      body: JSON.stringify({ suggestions: [] }),
    });

    assert.equal(response.status, 400);
    assert.match(response.body.error, /vazia/);
  });

  void it('valida o corpo antes de gravar', async () => {
    // Sem `DATABASE_URL`, validação que passasse apareceria como 500.
    const response = await send('/api/suggestions', {
      method: 'post',
      body: JSON.stringify({ suggestions: ['ok', 42] }),
    });

    assert.equal(response.status, 400);
    assert.match(response.body.error, /suggestions\[1\]/);
  });
});
