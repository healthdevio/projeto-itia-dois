import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type {
  Conversation,
  ConversationState,
} from '../../../src/models/conversation.js';
import type { Message } from '../../../src/models/message.js';
import type { Suggestion } from '../../../src/models/suggestion.js';
import type { HostContextService } from '../../../src/services/host/host-context.service.js';
import {
  MessageProcessingService,
  type MessageProcessingRepositories,
} from '../../../src/services/message-processing/message-processing.service.js';
import { SseEventValidatorService } from '../../../src/services/sse-event-validator.service.js';
import {
  SseBroadcaster,
  type SseChannel,
} from '../../../src/services/sse/broadcaster.js';
import { SseService } from '../../../src/services/sse/sse.service.js';
import type { IAOrchestrator } from '../../../../packages/omnia-ai/orchestration/index.js';
import type { AIProvider } from '../../../src/services/ai/provider.js';
import { DEFAULT_CHAT_CONFIG } from '../../../src/models/chat-config.js';
import { validateChatRequest } from '../../../src/models/chat-request.js';

class RecordingChannel implements SseChannel {
  readonly events: { type: string; data: unknown }[] = [];
  private readonly controller = new AbortController();
  readonly abortSignal = new AbortController().signal;

  constructor(private readonly currentState: () => ConversationState) {}

  write(event: { type: string; data: unknown }): boolean {
    if (event.type === 'message.started') {
      assert.equal(this.currentState(), 'streaming');
    }
    this.events.push(event);
    return true;
  }

  close(): void {}
  abort(): void {
    this.controller.abort();
  }
  get ownerId(): string | undefined {
    return 'integration-user';
  }
  setOwner(_userId: string): void {}
}

function makeConversation(): Conversation {
  const now = new Date().toISOString();
  return {
    id: 'conversation-authoritative',
    state: 'idle',
    messages: [],
    created_at: now,
    updated_at: now,
  };
}

describe('SSE + processamento da mensagem (integração)', () => {
  it('coordena estado, fragmentos, correlação e conclusão usando o processador real', async () => {
    const conversation = makeConversation();
    const repositories: MessageProcessingRepositories = {
      getOrCreateActiveConversation: async () => conversation,
      getHistoryIds: async () => [],
      appendMessage: async (message: Message, role: 'user' | 'assistant') => ({
        ...message,
        role,
      }),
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
    const orchestrator = {
      async processar() {
        return { response: '', suggestions: [], knowledgeSources: [] };
      },
    } as unknown as IAOrchestrator;
    const provider: AIProvider = {
      name: 'controlled-test-provider',
      describe: () => 'controlled test provider',
      async respond(request) {
        if (request.message === 'pergunta') {
          await request.onDelta?.('parte-1');
          await request.onDelta?.(' parte-2');
          return { response: 'parte-1 parte-2', suggestions: [] };
        }
        return { response: '{}', suggestions: [] };
      },
    };
    const hostContext = {
      load: async () => undefined,
    } as unknown as HostContextService;
    const processing = new MessageProcessingService(hostContext, {
      orchestrator,
      repositories,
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
    });
    const channel = new RecordingChannel(() => conversation.state);
    const sse = new SseService(
      new SseBroadcaster(),
      processing,
      new SseEventValidatorService(),
    );
    const connectionId = sse.openConnection(channel, 'integration-user');
    const parsed = validateChatRequest({
      request_id: 'request-integration-24',
      message_id: 'message-integration-24',
      message: 'pergunta',
      origin: 'frontend',
      config: DEFAULT_CHAT_CONFIG,
    });
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;

    const response = await sse.streamMessage(
      'integration-user',
      parsed.data,
      connectionId,
    );

    assert.equal(response.conversation_id, conversation.id);
    assert.equal(conversation.state, 'success');
    assert.deepEqual(
      channel.events.map(({ type }) => type),
      [
        'connection.opened',
        'message.started',
        'message.delta',
        'message.delta',
        'message.completed',
      ],
    );
    const messageEvents = channel.events.filter(({ type }) =>
      type.startsWith('message.'),
    );
    for (const { data } of messageEvents) {
      const payload = data as {
        request_id: string;
        conversation_id: string;
        message_id: string;
      };
      assert.equal(payload.request_id, 'request-integration-24');
      assert.equal(payload.conversation_id, 'conversation-authoritative');
      assert.equal(payload.message_id, 'message-integration-24');
    }
    assert.deepEqual(
      messageEvents
        .filter(({ type }) => type === 'message.delta')
        .map(({ data }) => (data as { delta: string }).delta),
      ['parte-1', ' parte-2'],
    );
    sse.closeConnection(connectionId);
  });
});
