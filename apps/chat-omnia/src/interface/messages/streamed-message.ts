import type { ChatMessage } from './MessageItem';

export function ensureAssistantMessage(
  messages: ChatMessage[],
  messageId: string,
  date?: string,
): ChatMessage[] {
  if (messages.some((message) => message.message_id === messageId)) {
    return messages;
  }
  return [
    ...messages,
    { message_id: messageId, content: '', author: 'omnia', date },
  ];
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
  return messages.flatMap((message) => {
    if (message.message_id !== messageId || message.author !== 'omnia') {
      return [message];
    }
    return message.content.trim() ? [{ ...message, incomplete: true }] : [];
  });
}

export function removeEmptyAssistantMessage(
  messages: ChatMessage[],
  messageId: string,
): ChatMessage[] {
  return messages.filter(
    (message) =>
      message.message_id !== messageId ||
      message.author !== 'omnia' ||
      message.content.length > 0,
  );
}
