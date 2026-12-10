import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { Logger, type INestApplication } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { ApiExceptionFilter } from '../../src/common/filters/api-exception.filter.js';
import { MessagesController } from '../../src/controllers/messages.controller.js';

import { DEFAULT_CHAT_CONFIG } from '../../src/models/chat-config.js';
import type { ChatRequest } from '../../src/models/chat-request.js';
import { AIError } from '../../src/services/ai/index.js';
import {
  MessageProcessingService,
  type MessageProcessingResult,
} from '../../src/services/message-processing/index.js';

interface RecordedCall {
  userId: string;
  request: ChatRequest;
  tenant?: string;
  signal?: AbortSignal;
}

let app: INestApplication;
let lastCall: RecordedCall | null = null;
let transitionedToErrorFor: string[] = [];
let erros: string[] = [];
let avisos: string[] = [];
const loggerErrorOriginal = Logger.prototype.error;
const loggerWarnOriginal = Logger.prototype.warn;
let nextHandler: (
  userId: string,
  req: ChatRequest,
  tenant?: string,
  signal?: AbortSignal,
) => Promise<MessageProcessingResult>;

const defaultResult = (req: ChatRequest): MessageProcessingResult => ({
  request_id: req.request_id,
  conversation_id: 'conv-rest-1',
  message_id: req.message_id,
  ai_response: 'Resposta via REST',
  state: 'success',
  suggestions: [{ suggestion_id: 'sg-1', text: 'Detalhar mais' }],
  config: DEFAULT_CHAT_CONFIG,
});

const processingStub = {
  async processMessage(
    userId: string,
    req: ChatRequest,
    tenant?: string,
    _onDelta?: (delta: string) => void,
    signal?: AbortSignal,
  ): Promise<MessageProcessingResult> {
    lastCall = { userId, request: req, tenant, signal };
    return nextHandler(userId, req, tenant, signal);
  },
  async transitionToError(userId: string): Promise<void> {
    transitionedToErrorFor.push(userId);
  },
  processRestMessage(
    userId: string,
    req: ChatRequest,
    tenant?: string,
    signal?: AbortSignal,
  ) {
    return MessageProcessingService.prototype.processRestMessage.call(
      this,
      userId,
      req,
      tenant,
      signal,
    );
  },
};

before(async () => {
  Logger.prototype.error = function (message: unknown, ...rest: unknown[]) {
    erros.push(String(message));
    return loggerErrorOriginal.call(this, message, ...rest);
  };
  Logger.prototype.warn = function (message: unknown, ...rest: unknown[]) {
    avisos.push(String(message));
    return loggerWarnOriginal.call(this, message, ...rest);
  };

  const moduleRef = await Test.createTestingModule({
    controllers: [MessagesController],
    providers: [
      {
        provide: APP_FILTER,
        useClass: ApiExceptionFilter,
      },
      {
        provide: MessageProcessingService,
        useValue: processingStub,
      },
    ],
  }).compile();

  app = moduleRef.createNestApplication();
  await app.init();
});

after(async () => {
  await app.close();
  Logger.prototype.error = loggerErrorOriginal;
  Logger.prototype.warn = loggerWarnOriginal;
});

beforeEach(() => {
  lastCall = null;
  transitionedToErrorFor = [];
  erros = [];
  avisos = [];
  nextHandler = async (_userId, req) => defaultResult(req);
});

async function postRest(body: unknown, headers: Record<string, string> = {}) {
  let req = request(app.getHttpServer())
    .post('/api/messages')
    .set('Content-Type', 'application/json');

  for (const [name, value] of Object.entries(headers)) {
    req = req.set(name, value);
  }

  return req.send(JSON.stringify(body));
}

const validPayload = {
  request_id: 'req-rest-1',
  message_id: 'msg-rest-1',
  message: 'Olá Omnia',
  origin: 'frontend',
};

void describe('POST /api/messages · fluxo REST completo', () => {
  void it('envia ChatRequest validado, devolve 200 ApiResponse<ChatResponse> e propaga X-Request-Id', async () => {
    const response = await postRest(validPayload);

    assert.equal(response.status, 200);
    assert.equal(response.headers['x-request-id'], 'req-rest-1');
    assert.deepEqual(response.body, {
      success: true,
      data: {
        request_id: 'req-rest-1',
        conversation_id: 'conv-rest-1',
        message_id: 'msg-rest-1',
        ai_response: 'Resposta via REST',
        state: 'success',
        suggestions: [{ suggestion_id: 'sg-1', text: 'Detalhar mais' }],
        config: DEFAULT_CHAT_CONFIG,
      },
    });

    assert.ok(lastCall);
    assert.equal(lastCall.userId, 'anonymous');
    assert.equal(lastCall.tenant, undefined);
    assert.equal(lastCall.request.request_id, 'req-rest-1');
    assert.ok(lastCall.signal instanceof AbortSignal);
    assert.deepEqual(transitionedToErrorFor, []);
  });

  void it('retorna 500 seguro e transita para error quando o ChatResponse viola o contrato', async () => {
    nextHandler = async (_userId, req) => ({
      ...defaultResult(req),
      conversation_id: '',
    });

    const response = await postRest(validPayload);

    assert.equal(response.status, 500);
    assert.equal(response.headers['x-request-id'], 'req-rest-1');
    assert.deepEqual(response.body, {
      success: false,
      error: 'Erro interno ao formatar resposta do chat',
    });
    assert.deepEqual(transitionedToErrorFor, ['anonymous']);
  });

  void it('não injeta linha nem formato no log de ChatResponse inválido (#23)', async () => {
    nextHandler = async (_userId, req) => ({
      ...defaultResult(req),
      conversation_id: '',
    });

    const ataque = 'req\n[Core] falso (request_id=%s)';
    const response = await postRest({ ...validPayload, request_id: ataque });

    assert.equal(response.status, 500);
    assert.equal(erros.length, 1);

    const parsed = JSON.parse(erros[0]) as Record<string, unknown>;
    assert.equal(parsed.event, 'chat.invalid_response');
    assert.equal(parsed.userId, 'anonymous');
    assert.equal(parsed.requestIdLength, ataque.length);
    // eslint-disable-next-line no-control-regex -- verifica a ausência de quebras injetadas
    assert.doesNotMatch(erros[0], /[\r\n]/);
    assert.ok(!erros[0].includes(ataque), 'o request_id não é incluído no log');
  });

  void it('mapeia AIError para 502 e transita conversa para error', async () => {
    nextHandler = async () => {
      throw new AIError('Provider de IA temporariamente indisponível');
    };

    const response = await postRest(validPayload);

    assert.equal(response.status, 502);
    assert.deepEqual(response.body, {
      success: false,
      error: 'Provider de IA temporariamente indisponível',
    });
    assert.deepEqual(transitionedToErrorFor, ['anonymous']);
  });

  void it('trata AbortError com 499 sem classificar como erro interno 500', async () => {
    nextHandler = async () => {
      const error = new Error('Operação cancelada pelo cliente');
      error.name = 'AbortError';
      throw error;
    };

    const response = await postRest(validPayload);

    assert.equal(response.status, 499);
    assert.deepEqual(response.body, {
      success: false,
      error: 'Requisição cancelada pelo cliente',
    });
    assert.deepEqual(transitionedToErrorFor, ['anonymous']);
  });

  void it('registra cancelamento sem quebra de linha nem formato controlado (#25)', async () => {
    nextHandler = async () => {
      const error = new Error('Operação cancelada pelo cliente');
      error.name = 'AbortError';
      throw error;
    };

    const ataque = 'req\r\n[Core] cancelado: %s';
    const response = await postRest({ ...validPayload, request_id: ataque });

    assert.equal(response.status, 499);
    assert.equal(avisos.length, 1);

    const parsed = JSON.parse(avisos[0]) as Record<string, unknown>;
    assert.equal(parsed.event, 'http.request_aborted');
    assert.equal(parsed.requestId, 'req [Core] cancelado: %s');
    // eslint-disable-next-line no-control-regex -- verifica a ausência de quebras no registro
    assert.doesNotMatch(avisos[0], /[\r\n]/);
  });

  void it('oculta detalhes internos em erro inesperado e retorna 500 seguro', async () => {
    nextHandler = async () => {
      throw new Error('postgres://secret:password@db/omnia');
    };

    const response = await postRest(validPayload);

    assert.equal(response.status, 500);
    assert.deepEqual(response.body, {
      success: false,
      error: 'Erro interno do servidor',
    });
    assert.doesNotMatch(response.body.error, /postgres|password/);
    assert.deepEqual(transitionedToErrorFor, ['anonymous']);
  });
});
