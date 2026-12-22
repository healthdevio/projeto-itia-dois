import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DEFAULT_CHAT_CONFIG } from '../../../src/models/chat-config.js';
import type { ChatRequest } from '../../../src/models/chat-request.js';
import type {
  Conversation,
  ConversationState,
} from '../../../src/models/conversation.js';
import type { Message } from '../../../src/models/message.js';
import type { Suggestion } from '../../../src/models/suggestion.js';
import type { RequestIdentity } from '../../../src/middleware/identity.js';
import { AIError } from '../../../src/services/ai/error.js';
import type { AIContext } from '../../../src/services/ai/context.js';
import type {
  AIProvider,
  AIProviderRequest,
} from '../../../src/services/ai/provider.js';
import type { HostContextService } from '../../../src/services/host/host-context.service.js';
import type { IAOrchestrator } from '../../../../packages/omnia-ai/orchestration/index.js';
import type { AIOrchestrationResponse } from '../../../../packages/sdk/contracts/index.js';
import {
  DEFAULT_AGENT_CONFIG,
  type AgentConfigValues,
} from '../../../../packages/sdk/src/agent-config.js';
import {
  KNOWLEDGE_RETRIEVAL_FAILURE_MESSAGE,
  MessageProcessingService,
  resolveKnowledgeFallback,
  type MessageProcessingRepositories,
} from '../../../src/services/message-processing/message-processing.service.js';
import {
  SseBroadcaster,
  type SseChannel,
} from '../../../src/services/sse/broadcaster.js';
import { SseService } from '../../../src/services/sse/sse.service.js';
import { SseEventValidatorService } from '../../../src/services/sse-event-validator.service.js';
import { validateChatRequest } from '../../../src/models/chat-request.js';
import { TEST_MANDATORY_GUIDANCE } from '../../helpers/knowledge-fixtures.js';

const comercial: AgentConfigValues = {
  ...DEFAULT_AGENT_CONFIG,
  name: 'Assistente Comercial',
  customInstructions: 'Use apenas o catálogo comercial.',
  insufficientEvidenceMessage:
    'Não encontrei essa informação comercial na base. Fale com o time comercial.',
};

const suporte: AgentConfigValues = {
  ...DEFAULT_AGENT_CONFIG,
  name: 'Suporte Técnico',
  customInstructions: 'Siga o roteiro de diagnóstico técnico.',
  insufficientEvidenceMessage:
    'Não encontrei essa informação técnica na base. Abra um chamado técnico.',
};

function makeConversation(id = 'conversation-1'): Conversation {
  const now = new Date().toISOString();
  return {
    id,
    state: 'idle',
    messages: [],
    created_at: now,
    updated_at: now,
  };
}

function repositoriesFor(
  conversation: Conversation,
  appended: Array<{ message: Message; role: 'user' | 'assistant' }>,
): MessageProcessingRepositories {
  return {
    getOrCreateActiveConversation: async () => conversation,
    getHistoryIds: async () => [],
    appendMessage: async (message: Message, role: 'user' | 'assistant') => {
      appended.push({ message, role });
      return { ...message, role };
    },
    transitionConversationState: async (
      _userId: string,
      state: ConversationState,
    ) => {
      conversation.state = state;
    },
    getActiveSuggestions: async () => [],
    replaceActiveSuggestions: async (
      _userId: string,
      suggestions: Suggestion[],
    ) => suggestions,
  };
}

function makeIdentity(agentId = 'agent-comercial'): RequestIdentity {
  return {
    userId: 'registry:user',
    tenantId: 'tenant-a',
    integrationId: 'portal',
    knowledgeHostId: 'host_a',
    knowledgePolicy: 'optional',
    hostAccount: {
      hostId: 'portal',
      subject: 'alice',
      sessionId: 'session-1',
    },
    widget: {
      agentId,
      origin: 'https://host.test',
      installation: false,
      name: 'Assistente Comercial',
      active: true,
      hostName: 'Portal',
    },
  };
}

function makeRequest(messageId = 'message-1', message = 'oi'): ChatRequest {
  return {
    request_id: `request-${messageId}`,
    message_id: messageId,
    message,
    origin: 'frontend',
    config: DEFAULT_CHAT_CONFIG,
  };
}

function recordingProvider(
  response = 'Resposta do modelo',
): AIProvider & { calls: AIProviderRequest[] } {
  const calls: AIProviderRequest[] = [];
  return {
    name: 'recording',
    describe: () => 'recording provider',
    calls,
    async respond(request) {
      calls.push(request);
      return { response, suggestions: [] };
    },
  };
}

const mockHostContext = {
  load: async () => undefined,
} as unknown as HostContextService;

function makeService(options: {
  orchestrator: () => Promise<AIOrchestrationResponse>;
  provider?: AIProvider;
  resolveAgentConfig?: (
    identity: RequestIdentity,
  ) => Promise<AgentConfigValues>;
  publications?: Array<{
    knowledgeBaseId: string;
    releaseId: string;
    scope: 'global' | 'host';
    hostId: string | null;
  }>;
  conversation?: Conversation;
}) {
  const conversation = options.conversation ?? makeConversation();
  const appended: Array<{ message: Message; role: 'user' | 'assistant' }> = [];
  const provider = options.provider ?? recordingProvider();
  const service = new MessageProcessingService(mockHostContext, {
    orchestrator: {
      processar: options.orchestrator,
    } as unknown as IAOrchestrator,
    repositories: repositoriesFor(conversation, appended),
    aiProvider: provider,
    resolveKnowledgeSnapshot: async () => ({
      publications: (options.publications ?? []) as never,
      mandatoryGuidance: TEST_MANDATORY_GUIDANCE,
    }),
    resolveAgentConfig: options.resolveAgentConfig ?? (async () => comercial),
  });
  return { service, conversation, appended, provider };
}

describe('fallback determinístico da base de conhecimento', () => {
  it('classifica evidência insuficiente, falha operacional e conversa geral de forma distinta', () => {
    const insufficient = resolveKnowledgeFallback(
      {
        knowledgeRetrieval: {
          requestId: 'm1',
          status: 'empty',
        },
      },
      comercial,
      'm1',
    );
    assert.deepEqual(insufficient, {
      kind: 'insufficient_evidence',
      text: comercial.insufficientEvidenceMessage,
    });

    for (const status of ['failed', 'invalid'] as const) {
      assert.deepEqual(
        resolveKnowledgeFallback(
          {
            knowledgeRetrieval: {
              requestId: 'm1',
              status,
              error: 'falha',
            },
          },
          comercial,
          'm1',
        ),
        {
          kind: 'retrieval_failure',
          text: KNOWLEDGE_RETRIEVAL_FAILURE_MESSAGE,
        },
      );
    }

    assert.deepEqual(
      resolveKnowledgeFallback(
        {
          knowledgeRetrieval: {
            requestId: 'outro-message-id',
            status: 'empty',
          },
        },
        comercial,
        'm1',
      ),
      {
        kind: 'retrieval_failure',
        text: KNOWLEDGE_RETRIEVAL_FAILURE_MESSAGE,
      },
    );

    assert.equal(
      resolveKnowledgeFallback(
        { knowledgeRetrieval: { requestId: 'm1', status: 'success' } },
        comercial,
        'm1',
      ),
      null,
    );
    assert.equal(resolveKnowledgeFallback({}, comercial, 'm1'), null);
  });

  it('usa a mensagem configurada para evidência insuficiente sem chamar o modelo nem simular citações ou transferência', async () => {
    let modelCalls = 0;
    const provider: AIProvider = {
      name: 'forbidden-on-fallback',
      describe: () => 'forbidden',
      async respond() {
        modelCalls += 1;
        throw new Error('O modelo não deve ser chamado no fallback.');
      },
    };
    const { service, appended } = makeService({
      provider,
      orchestrator: async () => ({
        response: '',
        suggestions: [],
        knowledgeRetrieval: {
          requestId: 'message-empty',
          status: 'empty',
        },
      }),
    });
    const deltas: string[] = [];
    const result = await service.processMessage(
      'registry:user',
      makeRequest('message-empty'),
      'tenant-a',
      (delta) => {
        deltas.push(delta);
      },
      undefined,
      undefined,
      makeIdentity(),
    );
    assert.equal(modelCalls, 0);
    assert.equal(result.ai_response, comercial.insufficientEvidenceMessage);
    assert.deepEqual(deltas, [comercial.insufficientEvidenceMessage]);
    assert.match(result.ai_response, /time comercial/);
    assert.doesNotMatch(
      result.ai_response,
      /atendente|transfer|humano|\[\d+\]|fonte:|citação/i,
    );
    assert.equal(appended.at(-1)?.role, 'assistant');
    assert.equal(
      appended.at(-1)?.message.message,
      comercial.insufficientEvidenceMessage,
    );
  });

  it('distingue falha de recuperação da falta de evidência e retorna a mesma resposta em REST e SSE', async () => {
    const { service, conversation, appended } = makeService({
      orchestrator: async () => ({
        response: '',
        suggestions: [],
        knowledgeRetrieval: {
          requestId: 'message-failed',
          status: 'failed',
          error: 'HTTP 503',
        },
      }),
    });
    const rest = await service.processRestMessage(
      'registry:user',
      makeRequest('message-failed'),
      'tenant-a',
      undefined,
      makeIdentity(),
    );
    assert.equal(rest.ai_response, KNOWLEDGE_RETRIEVAL_FAILURE_MESSAGE);
    assert.notEqual(rest.ai_response, comercial.insufficientEvidenceMessage);
    assert.doesNotMatch(rest.ai_response, /atendente|humano|\[\d+\]/i);

    const events: Array<{ type: string; data: unknown }> = [];
    const channel: SseChannel = {
      abortSignal: new AbortController().signal,
      ownerId: undefined,
      write(event) {
        events.push(event);
        return true;
      },
      close() {},
      abort() {},
      setOwner() {},
    };
    const sse = new SseService(
      new SseBroadcaster(),
      service,
      new SseEventValidatorService(),
    );
    const identity = makeIdentity();
    const connectionId = sse.openConnection(channel, identity.userId, {
      tenantId: 'tenant-a',
      identity,
    });
    const parsed = validateChatRequest({
      ...makeRequest('message-sse'),
      config: DEFAULT_CHAT_CONFIG,
    });
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    const sseRequest = parsed.data;
    const response = await sse.streamMessage(
      identity.userId,
      sseRequest,
      connectionId,
      'tenant-a',
      identity,
    );
    assert.equal(response.ai_response, KNOWLEDGE_RETRIEVAL_FAILURE_MESSAGE);
    assert.deepEqual(
      events
        .filter((event) => event.type === 'message.delta')
        .map((event) => (event.data as { delta: string }).delta),
      [KNOWLEDGE_RETRIEVAL_FAILURE_MESSAGE],
    );
    const completed = events.find(
      (event) => event.type === 'message.completed',
    );
    assert.ok(completed);
    assert.equal(conversation.state, 'success');
    assert.equal(
      appended.filter((entry) => entry.role === 'assistant').length,
      2,
    );
    sse.closeConnection(connectionId);
  });

  it('trata falha capturada na recuperação como fallback operacional quando não há base privada', async () => {
    const { service, provider } = makeService({
      orchestrator: async () => {
        throw new Error('RAG indisponível');
      },
      publications: [
        {
          knowledgeBaseId: 'base-global',
          releaseId: 'release-global',
          scope: 'global',
          hostId: null,
        },
      ],
    });
    const result = await service.processRestMessage(
      'registry:user',
      makeRequest('message-throw'),
      'tenant-a',
      undefined,
      makeIdentity(),
    );
    assert.equal(result.ai_response, KNOWLEDGE_RETRIEVAL_FAILURE_MESSAGE);
    assert.equal(
      (provider as AIProvider & { calls: unknown[] }).calls.length,
      0,
    );
  });

  it('bloqueia o turno com erro explícito quando a recuperação privada falha', async () => {
    const privatePublications = [
      {
        knowledgeBaseId: 'base-host',
        releaseId: 'release-host',
        scope: 'host' as const,
        hostId: 'host_a',
      },
    ];
    for (const orchestrator of [
      async () => ({
        response: '',
        suggestions: [],
        knowledgeRetrieval: {
          requestId: 'message-private',
          status: 'failed' as const,
          error: 'falha',
        },
      }),
      async (): Promise<AIOrchestrationResponse> => {
        throw new Error('falha privada');
      },
    ]) {
      const { service, provider } = makeService({
        orchestrator,
        publications: privatePublications,
      });
      await assert.rejects(
        service.processRestMessage(
          'registry:user',
          makeRequest('message-private'),
          'tenant-a',
          undefined,
          makeIdentity(),
        ),
        (error: unknown) =>
          error instanceof AIError &&
          error.code === 'knowledge_retrieval_failed',
      );
      assert.equal(
        (provider as AIProvider & { calls: unknown[] }).calls.length,
        0,
      );
    }
  });

  it('não aplica fallback de conhecimento em conversa geral e propaga falha do modelo', async () => {
    const { service, provider } = makeService({
      orchestrator: async () => ({
        response: '',
        suggestions: [],
      }),
    });
    const general = await service.processRestMessage(
      'registry:user',
      makeRequest('message-direct', 'Olá'),
      'tenant-a',
      undefined,
      makeIdentity(),
    );
    assert.equal(general.ai_response, 'Resposta do modelo');
    assert.equal(
      (provider as AIProvider & { calls: AIProviderRequest[] }).calls.length,
      1,
    );
    assert.equal(
      (provider as AIProvider & { calls: AIProviderRequest[] }).calls[0]
        ?.context.agent_config?.name,
      'Assistente Comercial',
    );

    const failing = makeService({
      provider: {
        name: 'failing-model',
        describe: () => 'failing',
        async respond() {
          throw new AIError('Modelo indisponível', 502, {
            code: 'provider_unavailable',
          });
        },
      },
      orchestrator: async () => ({
        response: '',
        suggestions: [],
      }),
    });
    await assert.rejects(
      failing.service.processRestMessage(
        'registry:user',
        makeRequest('message-model-failure', 'Olá'),
        'tenant-a',
        undefined,
        makeIdentity(),
      ),
      (error: unknown) =>
        error instanceof AIError && error.code === 'provider_unavailable',
    );
    assert.equal(failing.conversation.state, 'error');
  });

  it('resolve a configuração a cada turno e não mistura agentes do mesmo tenant', async () => {
    const configs = new Map<string, AgentConfigValues>([
      ['agent-comercial', comercial],
      ['agent-suporte', suporte],
    ]);
    const providerCalls: Array<{ agent: string; context: AIContext }> = [];
    const provider: AIProvider = {
      name: 'capture-context',
      describe: () => 'capture',
      async respond(request) {
        providerCalls.push({
          agent: request.context.agent_config?.name ?? 'ausente',
          context: request.context,
        });
        return { response: 'ok', suggestions: [] };
      },
    };
    const orchestrations: Array<() => Promise<AIOrchestrationResponse>> = [
      async () => ({
        response: '',
        suggestions: [],
        knowledgeRetrieval: {
          requestId: 'm-1',
          status: 'empty',
        },
      }),
      async () => ({ response: '', suggestions: [] }),
      async () => ({ response: '', suggestions: [] }),
    ];
    let next = 0;
    const { service } = makeService({
      provider,
      orchestrator: async () => orchestrations[next++]!(),
      resolveAgentConfig: async (identity) => {
        const config = configs.get(identity.widget?.agentId ?? '');
        if (!config) throw new Error('config indisponível');
        return config;
      },
    });

    const comercialIdentity = makeIdentity('agent-comercial');
    const first = await service.processRestMessage(
      comercialIdentity.userId,
      makeRequest('m-1'),
      'tenant-a',
      undefined,
      comercialIdentity,
    );
    assert.equal(first.ai_response, comercial.insufficientEvidenceMessage);

    const suporteIdentity = makeIdentity('agent-suporte');
    const second = await service.processRestMessage(
      suporteIdentity.userId,
      makeRequest('m-2'),
      'tenant-a',
      undefined,
      suporteIdentity,
    );
    assert.equal(second.ai_response, 'ok');
    assert.match(
      providerCalls[0]?.context.agent_config?.customInstructions ?? '',
      /roteiro de diagnóstico técnico/,
    );
    assert.doesNotMatch(
      providerCalls[0]?.context.agent_config?.customInstructions ?? '',
      /catálogo comercial/,
    );
    assert.equal(
      providerCalls[0]?.context.agent_config?.name,
      'Suporte Técnico',
    );

    // Atualização de configuração passa a valer no turno seguinte, sem cache.
    configs.set('agent-suporte', {
      ...suporte,
      customInstructions: 'Instrução técnica atualizada.',
      insufficientEvidenceMessage: 'Fallback técnico atualizado.',
    });
    const updated = await service.processRestMessage(
      suporteIdentity.userId,
      makeRequest('m-3'),
      'tenant-a',
      undefined,
      suporteIdentity,
    );
    assert.equal(updated.ai_response, 'ok');
    assert.equal(
      providerCalls[1]?.context.agent_config?.customInstructions,
      'Instrução técnica atualizada.',
    );
  });

  it('usa os padrões quando a resolução de configuração falha', async () => {
    const provider = recordingProvider();
    const { service } = makeService({
      provider,
      resolveAgentConfig: async () => {
        throw new Error('banco indisponível');
      },
      orchestrator: async () => ({ response: '', suggestions: [] }),
    });
    await service.processRestMessage(
      'registry:user',
      makeRequest('m-default'),
      'tenant-a',
      undefined,
      makeIdentity(),
    );
    const request = (provider as AIProvider & { calls: AIProviderRequest[] })
      .calls[0];
    assert.equal(
      request?.context.agent_config?.name,
      DEFAULT_AGENT_CONFIG.name,
    );
    assert.equal(
      request?.context.agent_config?.insufficientEvidenceMessage,
      DEFAULT_AGENT_CONFIG.insufficientEvidenceMessage,
    );
  });
});
