import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type { ChatRequest } from '../../models/chat-request.js';
import type { ChatResponse } from '../../models/chat-response.js';
import type { ConversationState } from '../../models/conversation.js';
import { transitionConversationState } from '../../repositories/conversation-repository.js';
import { sanitizeForLog } from '../../utils/sanitize-for-log.js';
import { MessageProcessingService } from '../message-processing/index.js';
import { SseEventValidatorService } from '../sse-event-validator.service.js';
import { SseBroadcaster, type SseChannel } from './broadcaster.js';

export type SseEventType =
  | 'connection.opened'
  | 'message.started'
  | 'message.delta'
  | 'message.completed'
  | 'message.error'
  | 'connection.closed'
  | 'conversation.state';

const NON_MESSAGE_EVENT_TYPES = new Set<SseEventType>([
  'connection.opened',
  'connection.closed',
  'conversation.state',
]);

export interface SseConnectionOpened {
  connectionId: string;
  requestId?: string;
}

export interface SseConnectionClosed {
  connectionId: string;
}

export interface OpenConnectionOptions {
  tenantId?: string;
  requestId?: string;
}

export type OwnerError =
  | { code: 'CONNECTION_NOT_FOUND' }
  | { code: 'CONNECTION_CLOSED' }
  | { code: 'CONNECTION_NOT_OWNER' };

export type ConnectionAccessResult =
  { ok: true; channel: SseChannel } | { ok: false; error: OwnerError };

type GetConversationId = (userId: string) => Promise<string>;

interface ConnectionMetadata {
  userId: string;
  tenantId?: string;
  requestId?: string;
}

export interface MessageStartedEvent {
  request_id: string;
  conversation_id: string;
  message_id: string;
  state: Extract<ConversationState, 'streaming'>;
}

export interface MessageDeltaEvent {
  request_id: string;
  conversation_id: string;
  message_id: string;
  delta: string;
}

export interface MessageCompletedEvent {
  request_id: string;
  conversation_id: string;
  message_id: string;
  state: Extract<ConversationState, 'success'>;
  suggestions: import('../../models/suggestion.js').Suggestion[];
  config: import('../../models/chat-config.js').ChatConfig;
}

export interface MessageErrorEvent {
  request_id: string;
  conversation_id: string;
  message_id: string;
  state: Extract<ConversationState, 'error'>;
  error: string;
}

@Injectable()
export class SseService implements OnModuleDestroy {
  private readonly logger = new Logger(SseService.name);
  private readonly connections = new Map<string, ConnectionMetadata>();
  private readonly streamQueues = new Map<string, Promise<void>>();
  private getConversationId?: GetConversationId;

  constructor(
    @Inject(SseBroadcaster) private readonly broadcaster: SseBroadcaster,
    @Inject(MessageProcessingService)
    private readonly processing: MessageProcessingService,
    @Inject(SseEventValidatorService)
    private readonly eventValidator: SseEventValidatorService,
  ) {}

  setGetConversationId(fn: GetConversationId): void {
    this.getConversationId = fn;
  }

  openConnection(
    channel: SseChannel,
    userId: string,
    options: OpenConnectionOptions = {},
  ): string {
    const connectionId = `sse-${randomUUID()}`;
    this.broadcaster.register(connectionId, channel);
    channel.setOwner(userId);
    this.connections.set(connectionId, {
      userId,
      tenantId: options.tenantId,
      requestId: options.requestId,
    });

    this.logger.debug(
      JSON.stringify({
        event: 'sse.service.connection_opened',
        connectionId: sanitizeForLog(connectionId),
        userId: sanitizeForLog(userId),
        requestId: options.requestId
          ? sanitizeForLog(options.requestId)
          : undefined,
      }),
    );

    const payload: SseConnectionOpened = options.requestId
      ? { connectionId, requestId: options.requestId }
      : { connectionId };

    channel.write({
      type: 'connection.opened',
      data: payload,
    });

    return connectionId;
  }

  closeConnection(connectionId: string): boolean {
    const channel = this.broadcaster.get(connectionId);
    if (!channel) {
      this.connections.delete(connectionId);
      return false;
    }

    if (!channel.abortSignal.aborted) {
      channel.write({
        type: 'connection.closed',
        data: { connectionId } as SseConnectionClosed,
      });
    }

    this.connections.delete(connectionId);
    this.broadcaster.unregister(connectionId);
    this.logger.debug(
      JSON.stringify({
        event: 'sse.service.connection_closed',
        connectionId: sanitizeForLog(connectionId),
      }),
    );
    return true;
  }

  assertConnectionAccess(
    connectionId: string,
    userId: string,
    tenantId?: string,
  ): ConnectionAccessResult {
    return this.assertOwner(connectionId, userId, tenantId, true);
  }

  private assertOwner(
    connectionId: string,
    userId: string,
    tenantId?: string,
    enforceTenant = false,
  ): ConnectionAccessResult {
    const channel = this.broadcaster.get(connectionId);
    if (!channel) {
      return { ok: false, error: { code: 'CONNECTION_NOT_FOUND' } };
    }

    const meta = this.connections.get(connectionId);
    const owner = meta?.userId ?? channel.ownerId;
    if (!owner || owner !== userId) {
      return { ok: false, error: { code: 'CONNECTION_NOT_OWNER' } };
    }

    if (
      enforceTenant &&
      (meta?.tenantId ?? undefined) !== (tenantId ?? undefined)
    ) {
      return { ok: false, error: { code: 'CONNECTION_NOT_OWNER' } };
    }

    if (channel.abortSignal.aborted) {
      return { ok: false, error: { code: 'CONNECTION_CLOSED' } };
    }

    return { ok: true, channel };
  }

  writeEvent(
    connectionId: string,
    userId: string,
    event: { type: SseEventType; data: unknown },
  ): boolean {
    // Message events must go through streamMessage's contract and sequence guard.
    if (!NON_MESSAGE_EVENT_TYPES.has(event.type)) return false;
    const validation = this.assertOwner(connectionId, userId);
    if (!validation.ok) {
      return false;
    }
    const { channel } = validation;
    const ok = channel.write({ type: event.type, data: event.data });
    if (!ok) {
      this.connections.delete(connectionId);
      this.broadcaster.unregister(connectionId);
    }
    return ok;
  }

  async transitionState(
    userId: string,
    to: ConversationState,
    connectionId?: string,
  ): Promise<void> {
    await transitionConversationState(userId, to);
    if (connectionId) {
      const active = await this.getActiveConversation(userId);
      this.writeEvent(connectionId, userId, {
        type: 'conversation.state',
        data: { conversationId: active.id, state: to },
      });
    }
  }

  streamMessage(
    userId: string,
    request: ChatRequest,
    connectionId: string,
    tenantId?: string,
  ): Promise<ChatResponse> {
    const previous = this.streamQueues.get(connectionId) ?? Promise.resolve();
    const operation = previous.then(() =>
      this.processStreamMessage(userId, request, connectionId, tenantId),
    );
    const queueTail = operation.then(
      () => undefined,
      () => undefined,
    );
    this.streamQueues.set(connectionId, queueTail);
    void queueTail.then(() => {
      if (this.streamQueues.get(connectionId) === queueTail) {
        this.streamQueues.delete(connectionId);
      }
    });
    return operation;
  }

  private async processStreamMessage(
    userId: string,
    request: ChatRequest,
    connectionId: string,
    tenantId?: string,
  ): Promise<ChatResponse> {
    const validation = this.assertOwner(
      connectionId,
      userId,
      tenantId,
      Boolean(tenantId),
    );
    if (!validation.ok) {
      const error = new Error(
        validation.error.code === 'CONNECTION_NOT_FOUND'
          ? 'Conexão SSE não encontrada'
          : validation.error.code === 'CONNECTION_NOT_OWNER'
            ? 'Conexão SSE não pertence a este usuário'
            : 'Conexão SSE encerrada',
      );
      (error as { code?: string }).code = validation.error.code;
      throw error;
    }

    const { channel } = validation;
    const signal = channel.abortSignal;

    const correlation = {
      request_id: request.request_id,
      conversation_id: '',
      message_id: request.message_id,
    };
    let started = false;
    let terminal = false;
    const emit = async (candidate: unknown): Promise<boolean> => {
      if (terminal || signal.aborted) return false;
      const decision = this.eventValidator.validateOutgoing(
        candidate,
        correlation,
      );
      if (decision.action !== 'emit') return false;
      const event = decision.event;
      const data = event.data;
      if (
        data.request_id !== correlation.request_id ||
        data.message_id !== correlation.message_id ||
        (correlation.conversation_id !== '' &&
          data.conversation_id !== correlation.conversation_id) ||
        (event.event === 'message.started' && started) ||
        (event.event === 'message.delta' && !started) ||
        ((event.event === 'message.completed' ||
          event.event === 'message.error') &&
          !started)
      ) {
        return false;
      }
      if (event.event === 'message.started') {
        correlation.conversation_id = event.data.conversation_id;
        started = true;
      }
      const written = channel.write({ type: event.event, data });
      if (!written) {
        this.connections.delete(connectionId);
        this.broadcaster.unregister(connectionId);
        return false;
      }
      try {
        await channel.waitForDrain?.();
      } catch {
        this.connections.delete(connectionId);
        this.broadcaster.unregister(connectionId);
        return false;
      }
      if (signal.aborted) return false;
      if (
        event.event === 'message.completed' ||
        event.event === 'message.error'
      ) {
        terminal = true;
      }
      return true;
    };

    let conversationId: string;
    try {
      conversationId = await this.resolveConversationId(userId);
    } catch (error) {
      // The contract requires a conversation_id; without one, no valid public
      // error event can be formed. Keep the internal cause on the server only.
      this.logger.error(
        JSON.stringify({
          event: 'sse.service.conversation_resolution_failed',
          requestId: sanitizeForLog(request.request_id),
        }),
      );
      throw error;
    }

    correlation.conversation_id = conversationId;

    if (
      !(await emit({
        event: 'message.started',
        data: {
          request_id: request.request_id,
          conversation_id: conversationId,
          message_id: request.message_id,
          state: 'streaming',
        },
      }))
    )
      throw new Error('Não foi possível iniciar o stream SSE');

    let fullResponse = '';
    let suggestions: ChatResponse['suggestions'] = [];
    let config: ChatResponse['config'];

    try {
      const response = await this.processing.processMessage(
        userId,
        request,
        tenantId,
        async (delta: string) => {
          fullResponse += delta;
          if (
            !(await emit({
              event: 'message.delta',
              data: {
                request_id: request.request_id,
                conversation_id: conversationId,
                message_id: request.message_id,
                delta,
              },
            }))
          ) {
            if (signal.aborted) {
              const error = new Error('Operação cancelada pelo cliente');
              error.name = 'AbortError';
              throw error;
            }
            throw new Error('Não foi possível transmitir atualização SSE');
          }
        },
        signal,
      );

      fullResponse = response.ai_response || fullResponse;
      suggestions = response.suggestions;
      config = response.config;

      if (response.state !== 'success') {
        throw new Error('Estado final inválido para conclusão SSE');
      }

      if (signal.aborted) {
        const error = new Error('Operação cancelada pelo cliente');
        error.name = 'AbortError';
        throw error;
      }

      if (
        !(await emit({
          event: 'message.completed',
          data: {
            request_id: response.request_id,
            conversation_id: response.conversation_id,
            message_id: response.message_id,
            state: response.state,
            suggestions,
            config,
          },
        }))
      )
        throw new Error('Não foi possível concluir o stream SSE');

      return response;
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        this.logger.debug(
          JSON.stringify({
            event: 'sse.service.stream_aborted',
            connectionId: sanitizeForLog(connectionId),
            userId: sanitizeForLog(userId),
            requestId: sanitizeForLog(request.request_id),
          }),
        );
        try {
          await this.processing.transitionToError(userId);
        } catch {}
        throw error;
      }

      const failure = this.eventValidator.handleStreamFailure(
        error,
        correlation,
      );
      await emit(failure.event);

      try {
        await this.processing.transitionToError(userId);
      } catch {}
      throw error;
    }
  }

  private async resolveConversationId(userId: string): Promise<string> {
    if (this.getConversationId) {
      return this.getConversationId(userId);
    }
    const { getOrCreateActiveConversation } =
      await import('../../repositories/conversation-repository.js');
    const conversation = await getOrCreateActiveConversation(userId);
    return conversation.id;
  }

  onModuleDestroy(): void {
    this.connections.clear();
    this.streamQueues.clear();
    this.broadcaster?.closeAll();
  }

  private async getActiveConversation(userId: string) {
    const { getOrCreateActiveConversation } =
      await import('../../repositories/conversation-repository.js');
    return getOrCreateActiveConversation(userId);
  }
}
