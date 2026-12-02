import { useEffect, useRef } from 'react';
import {
  IDLE_FEEDBACK,
  type FeedbackRating,
  type MessageFeedbackState,
} from '../../hooks/useMessageFeedback';
import MessageItem, { type ChatMessage } from './MessageItem';

interface MessageListProps {
  className?: string;
  messages: ChatMessage[];
  feedbackStates: Record<string, MessageFeedbackState>;
  onFeedback: (messageId: string, rating: FeedbackRating) => void;
  quickRepliesKey: string;
}

function MessageList({
  className,
  messages,
  feedbackStates,
  onFeedback,
  quickRepliesKey,
}: MessageListProps) {
  const listRef = useRef<HTMLElement>(null);
  const shouldFollowOutputRef = useRef(true);

  useEffect(() => {
    const list = listRef.current;
    if (!list || !shouldFollowOutputRef.current) return;

    list.scrollTo({ top: list.scrollHeight, behavior: 'smooth' });
  }, [messages, quickRepliesKey]);

  useEffect(() => {
    const list = listRef.current;
    if (!list || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      if (!shouldFollowOutputRef.current) return;

      list.scrollTo({ top: list.scrollHeight, behavior: 'smooth' });
    });
    observer.observe(list);

    return () => observer.disconnect();
  }, []);

  return (
    <main
      ref={listRef}
      className={`${className ? `${className} ` : ''}min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-3`}
      onScroll={(event) => {
        const list = event.currentTarget;
        shouldFollowOutputRef.current =
          list.scrollHeight - list.scrollTop - list.clientHeight <= 48;
      }}
    >
      {messages.map((message) => {
        const isIA = message.author === 'omnia';
        const feedback = isIA
          ? (feedbackStates[message.message_id] ?? IDLE_FEEDBACK)
          : undefined;

        return (
          <MessageItem
            key={message.message_id}
            {...message}
            feedback={feedback}
            onFeedback={
              isIA
                ? (rating) => onFeedback(message.message_id, rating)
                : undefined
            }
          />
        );
      })}
    </main>
  );
}

export default MessageList;
