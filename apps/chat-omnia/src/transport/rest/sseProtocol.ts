import type {
  ChatRequest,
  ChatResponse,
  SseMessageEvent,
  Suggestion,
} from '../../types/chat-contracts';
import { SseProtocolError } from './restApiErrors.ts';

type JsonRecord = Record<string, unknown>;

const KNOWN_SSE_EVENTS = new Set([
  'connection.opened',
  'message.started',
  'message.delta',
  'message.completed',
  'message.error',
]);

function knownSseEventName(value: string): string {
  return KNOWN_SSE_EVENTS.has(value) ? value : 'other';
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new SseProtocolError(`Evento SSE inválido: ${field}`);
  }
  return value;
}

function validateConfig(value: unknown): ChatResponse['config'] {
  if (!isRecord(value)) throw new SseProtocolError('Configuração SSE inválida');
  if (
    (value.language !== 'pt-BR' && value.language !== 'en-US') ||
    !['formal', 'neutral', 'informal'].includes(String(value.tone)) ||
    !['short', 'standard', 'detailed'].includes(String(value.response_length))
  ) {
    throw new SseProtocolError('Configuração SSE inválida');
  }
  return {
    language: value.language as ChatResponse['config']['language'],
    tone: value.tone as ChatResponse['config']['tone'],
    response_length:
      value.response_length as ChatResponse['config']['response_length'],
  };
}

function validateSuggestions(value: unknown): Suggestion[] {
  if (!Array.isArray(value))
    throw new SseProtocolError('Sugestões SSE inválidas');
  return value.map((suggestion) => {
    if (!isRecord(suggestion))
      throw new SseProtocolError('Sugestão SSE inválida');
    return {
      suggestion_id: requiredString(suggestion.suggestion_id, 'suggestion_id'),
      text: requiredString(suggestion.text, 'suggestion.text'),
    };
  });
}

function decodeMessageEvent(
  eventName: string,
  rawData: string,
  request: ChatRequest,
  conversationId: string | undefined,
  started: boolean,
): SseMessageEvent | null {
  if (
    eventName !== 'message.started' &&
    eventName !== 'message.delta' &&
    eventName !== 'message.completed' &&
    eventName !== 'message.error'
  ) {
    return null;
  }

  let value: unknown;
  try {
    value = JSON.parse(rawData) as unknown;
  } catch {
    throw new SseProtocolError('Dados JSON inválidos em evento SSE');
  }
  if (!isRecord(value)) throw new SseProtocolError('Payload SSE inválido');

  const requestId = requiredString(value.request_id, 'request_id');
  const eventConversationId = requiredString(
    value.conversation_id,
    'conversation_id',
  );
  const messageId = requiredString(value.message_id, 'message_id');
  if (requestId !== request.request_id || messageId !== request.message_id) {
    throw new SseProtocolError('Correlação SSE incompatível com a solicitação');
  }
  if (conversationId && eventConversationId !== conversationId) {
    throw new SseProtocolError('conversation_id divergente no fluxo SSE');
  }

  if (eventName === 'message.started') {
    if (started || value.state !== 'streaming') {
      throw new SseProtocolError('Transição de início SSE inválida');
    }
    return {
      event: eventName,
      data: {
        request_id: requestId,
        conversation_id: eventConversationId,
        message_id: messageId,
        state: 'streaming',
      },
    };
  }

  if (!started || !conversationId) {
    throw new SseProtocolError('Evento SSE recebido antes do início');
  }
  if (eventName === 'message.delta') {
    if (typeof value.delta !== 'string')
      throw new SseProtocolError('delta SSE inválido');
    return {
      event: eventName,
      data: {
        request_id: requestId,
        conversation_id: eventConversationId,
        message_id: messageId,
        delta: value.delta,
      },
    };
  }
  if (eventName === 'message.completed') {
    if (value.state !== 'success')
      throw new SseProtocolError('Conclusão SSE inválida');
    return {
      event: eventName,
      data: {
        request_id: requestId,
        conversation_id: eventConversationId,
        message_id: messageId,
        state: 'success',
        suggestions: validateSuggestions(value.suggestions),
        config: validateConfig(value.config),
      },
    };
  }
  if (value.state !== 'error')
    throw new SseProtocolError('Evento de erro SSE inválido');
  return {
    event: eventName,
    data: {
      request_id: requestId,
      conversation_id: eventConversationId,
      message_id: messageId,
      state: 'error',
      error: requiredString(value.error, 'error'),
    },
  };
}

export { decodeMessageEvent, isRecord, knownSseEventName, requiredString };
