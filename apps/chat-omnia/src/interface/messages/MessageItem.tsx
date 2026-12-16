import type {
  FeedbackRating,
  MessageFeedbackState,
} from '../../hooks/useMessageFeedback';
import MessageFeedback from './MessageFeedback';
import { formatDateTime } from '../../utils/formatDateTime';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';

const markdownComponents: Components = {
  p: ({ children }) => <p className="my-2 first:mt-0 last:mb-0">{children}</p>,
  h1: ({ children }) => (
    <h1 className="mb-2 mt-4 text-base font-semibold leading-snug first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mb-2 mt-4 text-sm font-semibold leading-snug first:mt-0">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mb-1 mt-3 text-sm font-semibold leading-snug first:mt-0">
      {children}
    </h3>
  ),
  ul: ({ children }) => (
    <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>
  ),
  li: ({ children }) => <li className="pl-0.5">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-2 border-l-2 border-current/30 pl-3 italic">
      {children}
    </blockquote>
  ),
  a: ({ children, href }) => (
    <a className="text-primary underline underline-offset-2" href={href}>
      {children}
    </a>
  ),
  pre: ({ children }) => (
    <pre className="my-2 overflow-x-auto rounded-md bg-background/70 p-3 text-xs">
      {children}
    </pre>
  ),
  code: ({ children }) => (
    <code className="rounded bg-background/70 px-1 py-0.5 font-mono text-[0.9em]">
      {children}
    </code>
  ),
  table: ({ children }) => (
    <table className="my-2 block max-w-full overflow-x-auto border-collapse text-left">
      {children}
    </table>
  ),
  th: ({ children }) => (
    <th className="border border-current/20 px-2 py-1 font-semibold">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border border-current/20 px-2 py-1">{children}</td>
  ),
  hr: () => <hr className="my-3 border-current/20" />,
};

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
  const hasContent = content.trim().length > 0;
  const dataFormatada = formatDateTime(date);
  const showTimestamp = Boolean(
    date && dataFormatada && (isUser || hasContent),
  );
  const avaliavel = !isUser && Boolean(message_id) && feedback && onFeedback;

  return (
    <div className={'mb-2 flex ' + (isUser ? 'justify-end' : 'justify-start')}>
      <div className="min-w-0 max-w-[80%]">
        <div
          className={
            'break-words [overflow-wrap:anywhere] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ' +
            (isUser
              ? 'bg-primary text-primary-foreground shadow-xs'
              : 'border border-border/70 bg-[var(--assistant-bubble)] text-[var(--assistant-bubble-foreground)] shadow-2xs')
          }
        >
          <span className="sr-only">{isUser ? 'Você: ' : 'Omnia: '}</span>
          {isUser ? (
            content
          ) : (
            <ReactMarkdown
              components={markdownComponents}
              remarkPlugins={[remarkGfm, remarkBreaks]}
            >
              {content}
            </ReactMarkdown>
          )}
          {incomplete ? (
            <span className="mt-1 block text-xs font-medium text-destructive">
              Trecho incompleto — a resposta não foi concluída.
            </span>
          ) : null}
          {showTimestamp && date ? (
            <time
              dateTime={date}
              className="mt-1 block text-right text-[10px] font-medium text-current opacity-85"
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
