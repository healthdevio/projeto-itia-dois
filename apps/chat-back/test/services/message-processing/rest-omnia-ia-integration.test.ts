import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Response } from 'express';
import { MessagesController } from '../../../src/controllers/messages.controller.js';
import type { RequestIdentity } from '../../../src/middleware/identity.js';
import type { ApiResponse } from '../../../src/models/api-response.js';
import type { ChatRequest } from '../../../src/models/chat-request.js';
import type { ChatResponse } from '../../../src/models/chat-response.js';
import type {
  Conversation,
  ConversationState,
} from '../../../src/models/conversation.js';
import type { Message } from '../../../src/models/message.js';
import type { Suggestion } from '../../../src/models/suggestion.js';
import { AIError } from '../../../src/services/ai/index.js';
import type { HostContextService } from '../../../src/services/host/host-context.service.js';
import {
  MessageProcessingService,
  type MessageProcessingRepositories,
} from '../../../src/services/message-processing/message-processing.service.js';
import type {
  AIOrchestrationRequest,
  AIOrchestrationResponse,
} from '../../../../packages/sdk/contracts/index.js';
import type { IAOrchestrator } from '../../../../packages/omnia-ai/orchestration/index.js';

function createMockResponse() {
  const headers = new Map<string, string>();
  const listeners = new Map<string, Array<() => void>>();
  let statusCode = 200;
  let body: unknown;

  const res = {
    writableEnded: false,
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
      return this;
    },
    on(event: string, cb: () => void) {
      const list = listeners.get(event) ?? [];
      list.push(cb);
      listeners.set(event, list);
      return this;
    },
    off(event: string, cb: () => void) {
      const list = listeners.get(event) ?? [];
      listeners.set(
        event,
        list.filter((fn) => fn !== cb),
      );
      return this;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      this.writableEnded = true;
      return this;
    },
    emitClose() {
      for (const cb of listeners.get('close') ?? []) {
        cb();
      }
    },
  };

  return {
    res: res as unknown as Response & { emitClose: () => void },
    headers,
    getStatus: () => statusCode,
    getBody: () => body,
  };
}

function createFakeRepositories(
  conv: Conversation,
): MessageProcessingRepositories {
  return {
    getOrCreateActiveConversation: async () => conv,
    getHistoryIds: async () => [],
    appendMessage: async (msg: Message, role: 'user' | 'assistant') => ({
      ...msg,
      role,
    }),
    transitionConversationState: async (
      _userId: string,
      to: ConversationState,
    ) => {
      conv.state = to;
    },
    getActiveSuggestions: async () => [],
    replaceActiveSuggestions: async (
      _userId: string,
      incoming: Suggestion[],
    ) => incoming,
  };
}

function makeConversation(id: string): Conversation {
  const now = new Date().toISOString();
  return {
    id,
    state: 'idle',
    messages: [],
    created_at: now,
    updated_at: now,
  };
}

const mockHostContext = {
  load: async () => undefined,
} as unknown as HostContextService;

const baseRequest: ChatRequest = {
  request_id: 'req-task-20-001',
  message_id: 'msg-task-20-001',
  message: 'Qual o status da integração REST?',
  origin: 'frontend',
};

describe('Task 20 — Integração REST com Omnia IA (controlada)', () => {
  it('encaminha solicitação válida pelo fluxo REST até ChatResponse preservando correlação', async () => {
    const previousProvider = process.env.AI_PROVIDER;
    process.env.AI_PROVIDER = 'echo';

    const conv = makeConversation('conv-task-20-001');
    let capturedRequest: AIOrchestrationRequest | undefined;
    const fakeOrchestrator: Pick<IAOrchestrator, 'processar'> = {
      async processar(
        req: AIOrchestrationRequest,
      ): Promise<AIOrchestrationResponse> {
        capturedRequest = req;
        return {
          response: '',
          suggestions: [],
          knowledgeSources: [],
        };
      },
    };

    try {
      const service = new MessageProcessingService(mockHostContext, {
        orchestrator: fakeOrchestrator as unknown as IAOrchestrator,
        repositories: createFakeRepositories(conv),
      });
      const controller = new MessagesController(service);
      const { res, headers, getStatus, getBody } = createMockResponse();
      const identity: RequestIdentity = { userId: 'test-user-rest' };

      await controller.create(identity, baseRequest, res);

      assert.equal(getStatus(), 200);
      assert.equal(headers.get('x-request-id'), 'req-task-20-001');
      assert.ok(capturedRequest);
      assert.equal(capturedRequest.userId, 'test-user-rest');
      assert.equal(capturedRequest.message.message_id, 'msg-task-20-001');
      assert.ok(capturedRequest.signal);

      const envelope = getBody() as ApiResponse<ChatResponse>;
      assert.equal(envelope.success, true);
      assert.ok(envelope.data);
      assert.equal(envelope.data.request_id, 'req-task-20-001');
      assert.equal(envelope.data.message_id, 'msg-task-20-001');
      assert.equal(envelope.data.state, 'success');
      assert.ok(envelope.data.conversation_id.length > 0);
      assert.ok(
        envelope.data.ai_response.includes('Qual o status da integração REST?'),
      );
    } finally {
      if (previousProvider === undefined) {
        delete process.env.AI_PROVIDER;
      } else {
        process.env.AI_PROVIDER = previousProvider;
      }
    }
  });

  it('retorna 499 quando a requisição é cancelada via fechamento da resposta / AbortSignal', async () => {
    const previousProvider = process.env.AI_PROVIDER;
    process.env.AI_PROVIDER = 'echo';

    const conv = makeConversation('conv-task-20-002');
    let notifyOrchestratorStarted: (() => void) | undefined;
    const orchestratorStarted = new Promise<void>((resolve) => {
      notifyOrchestratorStarted = resolve;
    });

    const fakeOrchestrator: Pick<IAOrchestrator, 'processar'> = {
      async processar(
        req: AIOrchestrationRequest,
      ): Promise<AIOrchestrationResponse> {
        return new Promise<AIOrchestrationResponse>((resolve, reject) => {
          const onAbort = () => {
            clearTimeout(timer);
            const err = new Error('Operação cancelada pelo cliente');
            err.name = 'AbortError';
            reject(err);
          };

          const timer = setTimeout(() => {
            req.signal?.removeEventListener('abort', onAbort);
            resolve({ response: '', suggestions: [] });
          }, 1000);

          if (req.signal?.aborted) {
            onAbort();
            return;
          }

          req.signal?.addEventListener('abort', onAbort, { once: true });
          notifyOrchestratorStarted?.();
        });
      },
    };

    try {
      const service = new MessageProcessingService(mockHostContext, {
        orchestrator: fakeOrchestrator as unknown as IAOrchestrator,
        repositories: createFakeRepositories(conv),
      });
      const controller = new MessagesController(service);
      const { res, getStatus, getBody } = createMockResponse();
      const identity: RequestIdentity = { userId: 'test-user-abort' };

      const promise = controller.create(identity, baseRequest, res);
      await orchestratorStarted;
      res.emitClose();
      await promise;

      assert.equal(getStatus(), 499);
      const envelope = getBody() as ApiResponse;
      assert.equal(envelope.success, false);
    } finally {
      if (previousProvider === undefined) {
        delete process.env.AI_PROVIDER;
      } else {
        process.env.AI_PROVIDER = previousProvider;
      }
    }
  });

  it('retorna 502 de forma segura quando ocorre AIError', async () => {
    const previousProvider = process.env.AI_PROVIDER;
    process.env.AI_PROVIDER = 'echo';

    const conv = makeConversation('conv-task-20-003');
    const fakeOrchestrator: Pick<IAOrchestrator, 'processar'> = {
      async processar(): Promise<AIOrchestrationResponse> {
        throw new AIError('Falha controlada no orquestrador', 502);
      },
    };

    try {
      const service = new MessageProcessingService(mockHostContext, {
        orchestrator: fakeOrchestrator as unknown as IAOrchestrator,
        repositories: createFakeRepositories(conv),
      });
      const controller = new MessagesController(service);
      const { res, getStatus, getBody } = createMockResponse();
      const identity: RequestIdentity = { userId: 'test-user-error' };

      await controller.create(identity, baseRequest, res);

      assert.equal(getStatus(), 502);
      const envelope = getBody() as ApiResponse;
      assert.equal(envelope.success, false);
      assert.ok(
        typeof envelope.error === 'string' && envelope.error.length > 0,
      );
    } finally {
      if (previousProvider === undefined) {
        delete process.env.AI_PROVIDER;
      } else {
        process.env.AI_PROVIDER = previousProvider;
      }
    }
  });
});