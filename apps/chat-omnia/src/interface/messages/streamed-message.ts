import type { ChatMessage } from './MessageItem';

export function ensureAssistantMessage(
  messages: ChatMessage[],
  messageId: string,
): ChatMessage[] {
  if (messages.some((message) => message.message_id === messageId)) {
    return messages;
  }
  return [...messages, { message_id: messageId, content: '', author: 'omnia' }];
}

export function appendAssistantDelta(
  messages: ChatMessage[],
  messageId: string,
  delta: string,
): ChatMessage[] {
  let found = false;
  const updated = messages.map((message) => {
    if (message.message_id !== messageId) return message;
    found = true;
    return { ...message, content: message.content + delta };
  });
  return found ? updated : messages;
}

export function markAssistantMessageIncomplete(
  messages: ChatMessage[],
  messageId: string,
): ChatMessage[] {
  return messages.map((message) =>
    message.message_id === messageId && message.author === 'omnia'
      ? { ...message, incomplete: true }
      : message,
  );
}
