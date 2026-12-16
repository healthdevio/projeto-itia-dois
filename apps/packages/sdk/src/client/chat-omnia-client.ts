import {
  resolveClientConfig,
  type ChatOmniaClientConfig,
} from '../config/client-config.js';
import { ChatOmniaError } from '../errors/sdk-error.js';
import { HttpTransport } from '../transport/http-transport.js';
import {
  ChatOmniaStreamClient,
  type StreamMessageOptions,
  type StreamMessageResult,
} from './stream-client.js';
import type {
  ChatRequest,
  ChatResponse,
  Conversation,
  ConversationView,
} from '../contracts.js';

export class ChatOmniaClient {
  private readonly transport: HttpTransport;
  private readonly streamClient: ChatOmniaStreamClient;

  constructor(config: ChatOmniaClientConfig) {
    try {
      const resolvedConfig = resolveClientConfig(config);
      this.transport = new HttpTransport(resolvedConfig);
      this.streamClient = new ChatOmniaStreamClient(resolvedConfig);
    } catch (cause) {
      throw new ChatOmniaError(
        cause instanceof Error
          ? cause.message
          : 'Configuração inválida do SDK.',
        { code: 'CONFIGURATION', cause },
      );
    }
  }

  getCurrentConversation(signal?: AbortSignal): Promise<ConversationView> {
    return this.transport.request('/api/conversations/current', { signal });
  }

  getActiveConversation(signal?: AbortSignal): Promise<Conversation> {
    return this.transport.request('/api/conversations/active', { signal });
  }

  startNewConversation(signal?: AbortSignal): Promise<Conversation> {
    return this.transport.request('/api/conversations/rotate', {
      method: 'POST',
      signal,
    });
  }

  sendMessage(
    request: ChatRequest,
    signal?: AbortSignal,
  ): Promise<ChatResponse> {
    return this.transport.request('/api/messages', {
      method: 'POST',
      body: request,
      signal,
    });
  }

  streamMessage(
    request: ChatRequest,
    options: StreamMessageOptions = {},
  ): Promise<StreamMessageResult> {
    return this.streamClient.sendMessage(request, options);
  }
}
