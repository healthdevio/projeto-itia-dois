import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ApiExceptionFilter } from '../../../src/common/filters/api-exception.filter.js';
import { MessagesController } from '../../../src/controllers/messages.controller.js';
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
import type { HostToolCatalogService } from '../../../src/services/host/host-tool-catalog.service.js';
import type { HostToolExecutionService } from '../../../src/services/host/host-tool-execution.service.js';
import type { AIProvider } from '../../../src/services/ai/provider.js';
import {
  MessageProcessingService,
  type MessageProcessingRepositories,
} from '../../../src/services/message-processing/message-processing.service.js';
import type {
  AIOrchestrationRequest,
  AIOrchestrationResponse,
} from '../../../../packages/sdk/contracts/index.js';
import type { IAOrchestrator } from '../../../../packages/omnia-ai/orchestration/index.js';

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
    replaceActiveSuggestions: async (_userId: string, incoming: Suggestion[]) =>
      incoming,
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

async function createRestTestApp(service: MessageProcessingService) {
  const moduleRef = await Test.createTestingModule({
    controllers: [MessagesController],
    providers: [
      { provide: APP_FILTER, useClass: ApiExceptionFilter },
      { provide: MessageProcessingService, useValue: service },
    ],
  }).compile();

  const app = moduleRef.createNestApplication();
  await app.init();
  return app;
}

describe('Task 20 — Integração REST com Omnia IA (controlada)', () => {
  it('transporta resultado Host correlacionado do Core ao orquestrador e ao provider de IA', async () => {
    const previousEnabled = process.env.HOST_CONTEXT_ENABLED;
    process.env.HOST_CONTEXT_ENABLED = '1';
    const conv = makeConversation('conv-host-result-001');
    const call = {
      id: 'call-status-001',
      tool_name: 'get_request_status',
      arguments: { requestId: 'REQ-42' },
      context: { conversation_id: conv.id },
    };
    const catalog = {
      tools: [
        {
          name: call.tool_name,
          description: 'Status',
          input_schema: { type: 'object' },
        },
      ],
      chat_context: { permissions: ['request:read'] },
      identity: { userId: 'user-1' },
      conversationId: conv.id,
    };
    const hostToolCatalog = {
      getAvailableTools: async () => catalog,
    } as unknown as HostToolCatalogService;
    const hostToolExecution = {
      executeToolCall: async (input: { toolCall: typeof call }) => {
        assert.equal(input.toolCall.id, call.id);
        return {
          success: true as const,
          output: { status: 'approved' },
          host_called: true as const,
        };
      },
    } as unknown as HostToolExecutionService;
    let orchestrationCalls = 0;
    const fakeOrchestrator: Pick<IAOrchestrator, 'processar'> = {
      async processar(
        req: AIOrchestrationRequest,
      ): Promise<AIOrchestrationResponse> {
        orchestrationCalls += 1;
        if (orchestrationCalls % 2 === 1)
          return { response: '', suggestions: [], toolCall: call };
        assert.equal(req.pendingToolCall?.id, call.id);
        assert.deepEqual(req.toolResults?.[0], {
          tool_call_id: call.id,
          success: true,
          output: { status: 'approved' },
        });
        return {
          response: '',
          suggestions: [],
          toolInterpretations: [
            {
              toolCallId: orchestrationCalls === 2 ? call.id : 'other',
              status: 'success',
              summary: 'approved',
              useful: true,
              output: { status: 'approved' },
            },
          ],
        };
      },
    };
    let providerResult: unknown;
    const provider: AIProvider = {
      name: 'test',
      describe: () => 'test provider',
      async respond(req) {
        providerResult = req.context.tool_results?.[0];
        return { response: 'A solicitação está aprovada.', suggestions: [] };
      },
    };
    const service = new MessageProcessingService(
      mockHostContext,
      {
        orchestrator: fakeOrchestrator as unknown as IAOrchestrator,
        repositories: createFakeRepositories(conv),
        aiProvider: provider,
        resolveKnowledgeSnapshot: async () => ({
          publications: [],
          mandatoryGuidance: {
            releaseId: '00000000-0000-0000-0000-000000000001',
            sourceKey: 'omnia/global/core-guidance',
            sourceVersion: 'test',
            contentHash: 'a'.repeat(64),
            content: 'test guidance',
          },
        }),
      },
      hostToolCatalog,
      hostToolExecution,
    );

    try {
      const result = await service.processRestMessage(
        'user-1',
        { ...baseRequest, message: 'Qual o status?' },
        undefined,
        undefined,
        { userId: 'user-1' },
      );
      assert.equal(orchestrationCalls, 2);
      assert.deepEqual(providerResult, {
        tool_call_id: call.id,
        success: true,
        output: { status: 'approved' },
      });
      assert.equal(result.ai_response, 'A solicitação está aprovada.');
      providerResult = undefined;
      await assert.rejects(
        service.processRestMessage(
          'user-1',
          {
            ...baseRequest,
            message: 'Qual o status?',
            message_id: 'msg-other',
            request_id: 'req-other',
          },
          undefined,
          undefined,
          { userId: 'user-1' },
        ),
        /interpretação correlacionada/,
      );
      assert.equal(providerResult, undefined);
      fakeOrchestrator.processar = async () => ({
        response: '',
        suggestions: [],
        decision: {
          capability: 'tool',
          toolName: call.tool_name,
          reason: 'consulta',
        },
      });
      await assert.rejects(
        service.processRestMessage(
          'user-1',
          {
            ...baseRequest,
            message: 'Qual o status?',
            message_id: 'msg-none',
            request_id: 'req-none',
          },
          undefined,
          undefined,
          { userId: 'user-1' },
        ),
        /planejar a consulta/,
      );
      assert.equal(providerResult, undefined);
    } finally {
      if (previousEnabled === undefined)
        delete process.env.HOST_CONTEXT_ENABLED;
      else process.env.HOST_CONTEXT_ENABLED = previousEnabled;
    }
  });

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

    const service = new MessageProcessingService(mockHostContext, {
      orchestrator: fakeOrchestrator as unknown as IAOrchestrator,
      repositories: createFakeRepositories(conv),
      resolveKnowledgeSnapshot: async () => ({
        publications: [],
        mandatoryGuidance: {
          releaseId: '00000000-0000-0000-0000-000000000001',
          sourceKey: 'omnia/global/core-guidance',
          sourceVersion: 'test',
          contentHash: 'a'.repeat(64),
          content: 'test guidance',
        },
      }),
    });
    const app = await createRestTestApp(service);

    try {
      const response = await request(app.getHttpServer())
        .post('/api/messages')
        .send(baseRequest);

      assert.equal(response.status, 200);
      assert.equal(response.headers['x-request-id'], 'req-task-20-001');
      assert.ok(capturedRequest);
      assert.equal(capturedRequest.userId, 'anonymous');
      assert.equal(capturedRequest.message.message_id, 'msg-task-20-001');
      assert.ok(capturedRequest.signal);

      const envelope = response.body as ApiResponse<ChatResponse>;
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
      await app.close();
      if (previousProvider === undefined) {
        delete process.env.AI_PROVIDER;
      } else {
        process.env.AI_PROVIDER = previousProvider;
      }
    }
  });

  it('propaga AbortError e transita conversa para error quando cancelada via AbortSignal', async () => {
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
        resolveKnowledgeSnapshot: async () => ({
          publications: [],
          mandatoryGuidance: {
            releaseId: '00000000-0000-0000-0000-000000000001',
            sourceKey: 'omnia/global/core-guidance',
            sourceVersion: 'test',
            contentHash: 'a'.repeat(64),
            content: 'test guidance',
          },
        }),
      });
      const abortController = new AbortController();

      const promise = service.processRestMessage(
        'test-user-abort',
        baseRequest,
        undefined,
        abortController.signal,
      );
      await orchestratorStarted;
      abortController.abort();

      await assert.rejects(
        () => promise,
        (err: unknown) => err instanceof Error && err.name === 'AbortError',
      );
      assert.equal(conv.state, 'error');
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

    const service = new MessageProcessingService(mockHostContext, {
      orchestrator: fakeOrchestrator as unknown as IAOrchestrator,
      repositories: createFakeRepositories(conv),
      resolveKnowledgeSnapshot: async () => ({
        publications: [],
        mandatoryGuidance: {
          releaseId: '00000000-0000-0000-0000-000000000001',
          sourceKey: 'omnia/global/core-guidance',
          sourceVersion: 'test',
          contentHash: 'a'.repeat(64),
          content: 'test guidance',
        },
      }),
    });
    const app = await createRestTestApp(service);

    try {
      const response = await request(app.getHttpServer())
        .post('/api/messages')
        .send(baseRequest);

      assert.equal(response.status, 502);
      const envelope = response.body as ApiResponse;
      assert.equal(envelope.success, false);
      assert.ok(
        typeof envelope.error === 'string' && envelope.error.length > 0,
      );
      assert.equal(conv.state, 'error');
    } finally {
      await app.close();
      if (previousProvider === undefined) {
        delete process.env.AI_PROVIDER;
      } else {
        process.env.AI_PROVIDER = previousProvider;
      }
    }
  });
});
