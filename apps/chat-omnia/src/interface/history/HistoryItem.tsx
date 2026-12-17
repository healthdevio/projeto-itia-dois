import type { Conversation } from '../../types/chat-contracts';
import { formatDateTime } from '../../utils/formatDateTime';

interface HistoryItemProps {
  conversation: Conversation;
  isSelected?: boolean;
  onSelect?: (conversationId: string) => void;
}

/** Um item do histórico: conversa anterior com as suas mensagens. */
function HistoryItem({
  conversation,
  isSelected = false,
  onSelect,
}: HistoryItemProps) {
  const updatedAt = formatDateTime(conversation.updated_at);
  const createdAt = formatDateTime(conversation.created_at);
  const lastMessage = conversation.messages.at(-1);
  const count = conversation.messages.length;

  const content = (
    <article aria-label="Conversa anterior" className="text-left">
      {updatedAt ? (
        <time
          dateTime={conversation.updated_at}
          className="block truncate text-xs font-medium"
        >
          {updatedAt}
        </time>
      ) : null}
      {createdAt && createdAt !== updatedAt ? (
        <p className="truncate text-[11px] text-muted-foreground">
          Criada em {createdAt}
        </p>
      ) : null}
      <p className="text-[11px] text-muted-foreground">
        {count === 1 ? '1 mensagem' : `${count} mensagens`}
      </p>
      {lastMessage ? (
        <p className="mt-1 line-clamp-2 break-words text-xs text-muted-foreground">
          {lastMessage.role === 'user'
            ? 'Você: '
            : lastMessage.role === 'assistant'
              ? 'Omnia: '
              : ''}
          {lastMessage.message}
        </p>
      ) : null}
    </article>
  );

  return (
    <li
      className={`rounded-lg border p-2.5 text-xs transition-colors ${
        isSelected
          ? 'border-primary bg-sidebar-accent text-sidebar-accent-foreground'
          : 'border-sidebar-border bg-surface-elevated text-sidebar-foreground hover:bg-sidebar-accent/70'
      }`}
    >
      {onSelect ? (
        <button
          type="button"
          onClick={() => onSelect(conversation.id)}
          aria-current={isSelected ? 'true' : undefined}
          className="w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {content}
        </button>
      ) : (
        <div>{content}</div>
      )}
    </li>
  );
}

export default HistoryItem;
