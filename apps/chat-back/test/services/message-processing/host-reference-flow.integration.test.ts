import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DEFAULT_CHAT_CONFIG } from '../../../src/models/chat-config.js';
import type { Conversation } from '../../../src/models/conversation.js';
import type { Message } from '../../../src/models/message.js';
import type { Suggestion } from '../../../src/models/suggestion.js';
import type { AIProvider } from '../../../src/services/ai/provider.js';
import type { AIContext } from '../../../src/services/ai/context.js';
import type { RequestIdentity } from '../../../src/middleware/identity.js';
import {
  DEFAULT_HOST_CONTEXT_LIMITS,
  DEFAULT_HOST_CONTEXT_TIMEOUT_MS,
} from '../../../src/services/host/host-context.config.js';
import { HostContextService } from '../../../src/services/host/host-context.service.js';
import {
  DEFAULT_HOST_EXECUTION_LIMITS,
  DEFAULT_HOST_EXECUTION_TIMEOUT_MS,
} from '../../../src/services/host/host-execution.config.js';
import {
  createHttpHostIntegration,
  loadHostHttpConfig,
} from '../../../src/services/host/host-http-adapter.js';
import { HostToolCatalogService } from '../../../src/services/host/host-tool-catalog.service.js';
import { HostToolExecutionService } from '../../../src/services/host/host-tool-execution.service.js';
import { MessageProcessingService } from '../../../src/services/message-processing/message-processing.service.js';
import {
  IAOrchestrator,
  type ToolCallPlanner,
} from '../../../../packages/omnia-ai/orchestration/ia-orchestrator.js';
import { TEST_MANDATORY_GUIDANCE } from '../../helpers/knowledge-fixtures.js';

const DEMO_COMMON_ID = '00000000-0000-4000-8000-000000000001';
const DEMO_ADMIN_ID = '00000000-0000-4000-8000-000000000002';
const DEMO_API_KEY = 'local-reference-secret-test-only';

function conversation(): Conversation {
  const now = new Date().toISOString();
  return {
    id: 'host-reference-flow',
    state: 'idle',
    messages: [],
    created_at: now,
    updated_at: now,
  };
}

function repositories(conv: Conversation) {
  return {
    getOrCreateActiveConversation: async () => conv,
    getHistoryIds: async () => [],
    appendMessage: async (message: Message, role: 'user' | 'assistant') => ({
      ...message,
      role,
    }),
    transitionConversationState: async (
      _userId: string,
      state: Conversation['state'],
    ) => {
      conv.state = state;
    },
    getActiveSuggestions: async () => [],
    replaceActiveSuggestions: async (
      _userId: string,
      suggestions: Suggestion[],
    ) => suggestions,
  };
}

void describe('fluxo de referência REST e callback SSE com Host HTTP real', () => {
  void it('retorna explicação ao usuário comum, bloqueia relatório restrito e entrega resultado ao provider do administrador', async () => {
    const moduleUrl = new URL(
      '../../../../examples/host-reference/server.mjs',
      import.meta.url,
    );
    const { createReferenceHostServer } = (await import(moduleUrl.href)) as {
      createReferenceHostServer: (
        env: NodeJS.ProcessEnv,
      ) => import('node:http').Server;
    };
    const server = createReferenceHostServer({
      HOST_REFERENCE_API_KEY: DEMO_API_KEY,
      HOST_REFERENCE_ADMIN_USER_ID: DEMO_ADMIN_ID,
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const previousHostEnabled = process.env.HOST_CONTEXT_ENABLED;
    process.env.HOST_CONTEXT_ENABLED = '1';

    try {
      const address = server.address() as { port: number };
      const host = createHttpHostIntegration(
        loadHostHttpConfig({
          NODE_ENV: 'test',
          HOST_HTTP_BASE_URL: `http://127.0.0.1:${address.port}`,
          HOST_HTTP_ALLOWED_INTERNAL_HOSTS: '127.0.0.1',
          HOST_HTTP_API_KEY: DEMO_API_KEY,
        }),
      );
      const hostContext = new HostContextService(
        host,
        DEFAULT_HOST_CONTEXT_LIMITS,
        DEFAULT_HOST_CONTEXT_TIMEOUT_MS,
      );
      const catalog = new HostToolCatalogService(hostContext);
      const execution = new HostToolExecutionService(
        host,
        catalog,
        DEFAULT_HOST_EXECUTION_LIMITS,
        DEFAULT_HOST_EXECUTION_TIMEOUT_MS,
      );
      const proposed: string[] = [];
      const providerPayloads: AIContext[] = [];
      const planner: ToolCallPlanner = {
        async createToolCall({ tool, conversationId }) {
          proposed.push(tool.name);
          const arguments_ =
            tool.name === 'explain_module' ? { module: 'relatórios' } : {};
          return {
            id: `call-${proposed.length}`,
            tool_name: tool.name,
            arguments: arguments_,
            context: { conversation_id: conversationId },
          };
        },
      };
      const provider: AIProvider = {
        name: 'reference-test-provider',
        describe: () => 'provider de teste controlado',
        async respond(request) {
          providerPayloads.push(request.context);
          const toolResult = request.context.tool_results?.[0];
          const response = toolResult?.success
            ? `Resultado Host: ${JSON.stringify(toolResult.output)}`
            : request.context.host_context?.permissions?.includes(
                  'reports.admin_read',
                )
              ? 'Perguntei ao Host conforme suas permissões.'
              : 'Não tenho acesso aos relatórios administrativos.';
          await request.onDelta?.(response);
          return { response, suggestions: [] };
        },
      };
      const conv = conversation();
      const identityFor = (userId: string): RequestIdentity => ({
        userId,
        tenantId: 'reference',
        hostAccount: {
          hostId: 'host_reference',
          subject: userId,
          sessionId: `session-${userId}`,
        },
      });
      const service = new MessageProcessingService(
        hostContext,
        {
          orchestrator: new IAOrchestrator(planner),
          repositories: repositories(conv),
          aiProvider: provider,
          resolveKnowledgeSnapshot: async () => ({
            publications: [],
            mandatoryGuidance: TEST_MANDATORY_GUIDANCE,
          }),
        },
        catalog,
        execution,
      );

      const commonResult = await service.processRestMessage(
        DEMO_COMMON_ID,
        {
          request_id: 'reference-common-1',
          message_id: 'reference-common-message-1',
          message: 'Como funciona o módulo de relatórios?',
          origin: 'frontend',
          config: DEFAULT_CHAT_CONFIG,
        },
        'reference',
        undefined,
        identityFor(DEMO_COMMON_ID),
      );
      assert.match(commonResult.ai_response, /relatórios/iu);
      assert.equal(proposed.at(-1), 'explain_module');

      const callsBeforeRestrictedQuestion = proposed.length;
      const restrictedResult = await service.processRestMessage(
        DEMO_COMMON_ID,
        {
          request_id: 'reference-common-2',
          message_id: 'reference-common-message-2',
          message: 'Quais relatórios administrativos estão disponíveis?',
          origin: 'frontend',
          config: DEFAULT_CHAT_CONFIG,
        },
        'reference',
        undefined,
        identityFor(DEMO_COMMON_ID),
      );
      assert.match(restrictedResult.ai_response, /não tenho acesso/iu);
      assert.equal(proposed.length, callsBeforeRestrictedQuestion);

      const adminDeltas: string[] = [];
      await service.processMessage(
        DEMO_ADMIN_ID,
        {
          request_id: 'reference-admin-1',
          message_id: 'reference-admin-message-1',
          message: 'Quais relatórios administrativos estão disponíveis?',
          origin: 'frontend',
          config: DEFAULT_CHAT_CONFIG,
        },
        'reference',
        (delta) => {
          adminDeltas.push(delta);
        },
        undefined,
        undefined,
        identityFor(DEMO_ADMIN_ID),
      );
      assert.equal(proposed.at(-1), 'list_admin_reports');
      assert.match(adminDeltas.join(''), /Auditoria de acessos/iu);
      assert.ok(
        providerPayloads.some((context) =>
          context.tool_results?.some(
            (result) => result.tool_call_id === 'call-2' && result.success,
          ),
        ),
      );
    } finally {
      if (previousHostEnabled === undefined)
        delete process.env.HOST_CONTEXT_ENABLED;
      else process.env.HOST_CONTEXT_ENABLED = previousHostEnabled;
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});
