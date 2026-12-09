import type {
  FeedbackRating,
  MessageFeedbackState,
} from '../../hooks/useMessageFeedback';
import MessageFeedback from './MessageFeedback';
import { formatDateTime } from '../../utils/formatDateTime';

export interface MessageProps {
  content: string;
  author: 'user' | 'omnia';
  date?: string;
}

/** Mensagem com identificador estável, usado como chave e para o feedback. */
export interface ChatMessage extends MessageProps {
  message_id: string;
  incomplete?: boolean;
}

interface MessageItemProps extends ChatMessage {
  feedback?: MessageFeedbackState;
  onFeedback?: (rating: FeedbackRating) => void;
}

function MessageItem({
  content,
  author,
  date,
  message_id,
  incomplete = false,
  feedback,
  onFeedback,
}: MessageItemProps) {
  const isUser = author === 'user';
  const avaliavel = !isUser && Boolean(message_id) && feedback && onFeedback;
  const dataFormatada = formatDateTime(date);

  return (
    <div className={'mb-2 flex ' + (isUser ? 'justify-end' : 'justify-start')}>
      <div className="min-w-0 max-w-[80%]">
        <div
          className={
            'break-words [overflow-wrap:anywhere] rounded-lg px-3 py-2 text-sm ' +
            (isUser
              ? 'bg-primary text-primary-foreground'
              : 'bg-muted text-foreground')
          }
        >
          <span className="sr-only">{isUser ? 'Você: ' : 'Omnia: '}</span>
          {content}
          {incomplete ? (
            <span className="mt-1 block text-xs font-medium text-destructive">
              Trecho incompleto — a resposta não foi concluída.
            </span>
          ) : null}
          {date && dataFormatada ? (
            <time
              dateTime={date}
              className="mt-1 block text-right text-[10px] font-medium text-current"
            >
              {dataFormatada}
            </time>
          ) : null}
        </div>
        {avaliavel && feedback && onFeedback ? (
          <MessageFeedback state={feedback} onSelect={onFeedback} />
        ) : null}
      </div>
    </div>
  );
}

export default MessageItem;
