import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type { ChatRequest } from '../../models/chat-request.js';
import type { ChatResponse } from '../../models/chat-response.js';
import type { ConversationState } from '../../models/conversation.js';
import { transitionConversationState } from '../../repositories/conversation-repository.js';
import { sanitizeForLog } from '../../utils/sanitize-for-log.js';
import { MessageProcessingService } from '../message-processing/index.js';
import { SseBroadcaster, type SseChannel } from './broadcaster.js';

export type SseEventType =
  | 'connection.opened'
  | 'message.started'
  | 'message.delta'
  | 'message.completed'
  | 'message.error'
  | 'connection.closed'
  | 'conversation.state';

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
  private getConversationId?: GetConversationId;

  constructor(
    @Inject(SseBroadcaster) private readonly broadcaster: SseBroadcaster,
    @Inject(MessageProcessingService)
    private readonly processing: MessageProcessingService,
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

  async streamMessage(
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

    let conversationId: string;
    try {
      conversationId = await this.resolveConversationId(userId);
    } catch (error) {
      const providerFailure =
        error instanceof Error && error.name === 'AIError';
      this.writeEvent(connectionId, userId, {
        type: 'message.error',
        data: {
          request_id: request.request_id,
          conversation_id: '',
          message_id: request.message_id,
          state: 'error',
          error: providerFailure
            ? error.message
            : 'Erro ao recuperar conversa ativa',
        },
      });
      throw error;
    }

    this.writeEvent(connectionId, userId, {
      type: 'message.started',
      data: {
        request_id: request.request_id,
        conversation_id: conversationId,
        message_id: request.message_id,
        state: 'streaming',
      },
    });

    let fullResponse = '';
    let suggestions: ChatResponse['suggestions'] = [];
    let config: ChatResponse['config'];

    try {
      const response = await this.processing.processMessage(
        userId,
        request,
        tenantId,
        (delta: string) => {
          fullResponse += delta;
          this.writeEvent(connectionId, userId, {
            type: 'message.delta',
            data: {
              request_id: request.request_id,
              conversation_id: conversationId,
              message_id: request.message_id,
              delta,
            },
          });
        },
        signal,
      );

      fullResponse = response.ai_response || fullResponse;
      suggestions = response.suggestions;
      config = response.config;

      if (signal.aborted) {
        const error = new Error('Operação cancelada pelo cliente');
        error.name = 'AbortError';
        throw error;
      }

      this.writeEvent(connectionId, userId, {
        type: 'message.completed',
        data: {
          request_id: response.request_id,
          conversation_id: response.conversation_id,
          message_id: response.message_id,
          state: response.state,
          suggestions,
          config,
        },
      });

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
          await transitionConversationState(userId, 'error');
        } catch {}
        throw error;
      }

      const providerFailure =
        error instanceof Error && error.name === 'AIError';
      const messageError = providerFailure
        ? error.message
        : 'Erro interno ao processar mensagem via SSE';

      this.writeEvent(connectionId, userId, {
        type: 'message.error',
        data: {
          request_id: request.request_id,
          conversation_id: conversationId,
          message_id: request.message_id,
          state: 'error',
          error: messageError,
        },
      });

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
    this.broadcaster?.closeAll();
  }

  private async getActiveConversation(userId: string) {
    const { getOrCreateActiveConversation } =
      await import('../../repositories/conversation-repository.js');
    return getOrCreateActiveConversation(userId);
  }
}
