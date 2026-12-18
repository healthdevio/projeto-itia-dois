import { useRef, useState, type RefObject } from 'react';
import { Send } from 'lucide-react';

interface ChatInputProps {
  onSendMessage: (message: string) => void;
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
  isSending?: boolean;
  onStopGeneration?: () => void;
  initialValue?: string;
}

function ChatInput({
  onSendMessage,
  textareaRef: externalTextareaRef,
  isSending = false,
  onStopGeneration,
  initialValue = '',
}: ChatInputProps) {
  const [value, setValue] = useState(initialValue);
  const internalTextareaRef = useRef<HTMLTextAreaElement>(null);
  const textareaRef = externalTextareaRef ?? internalTextareaRef;
  const canSend = value.trim().length > 0 && !isSending;

  const sendMessage = () => {
    if (!canSend) return;

    onSendMessage(value);
    setValue('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
  };

  return (
    <footer className="shrink-0 border-t border-border bg-surface-subtle px-3 py-2">
      <div className="mx-auto w-full max-w-md">
        <div className="rounded-2xl border border-input bg-surface-elevated p-1.5 shadow-xs transition-shadow focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40">
          <form
            className="flex min-w-0 items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              sendMessage();
            }}
          >
            <label
              id="chat-input-label"
              htmlFor="chat-message"
              className="sr-only"
            >
              Mensagem para o Chat Omnia
            </label>
            <textarea
              id="chat-message"
              ref={textareaRef}
              rows={1}
              placeholder="Digite uma mensagem"
              aria-labelledby="chat-input-label"
              aria-describedby="chat-input-hint"
              className="min-h-10 max-h-24 min-w-0 flex-1 resize-none overflow-y-auto rounded-xl border border-border/80 bg-primary/10 px-3 py-2 text-base leading-5 text-foreground placeholder:text-muted-foreground outline-none [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-ring dark:bg-background/70 md:text-sm"
              value={value}
              readOnly={isSending}
              onChange={(event) => {
                setValue(event.target.value);
                event.currentTarget.style.height = 'auto';
                event.currentTarget.style.height = `${Math.min(event.currentTarget.scrollHeight, 96)}px`;
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  sendMessage();
                }
              }}
            />
            <span id="chat-input-hint" className="sr-only">
              Pressione Enter para enviar. Use Shift mais Enter para iniciar uma
              nova linha.
            </span>
            <button
              type={isSending ? 'button' : 'submit'}
              onClick={isSending ? onStopGeneration : undefined}
              aria-label={
                isSending ? 'Parar geração da resposta' : 'Enviar mensagem'
              }
              title={
                isSending ? 'Parar geração da resposta' : 'Enviar mensagem'
              }
              aria-disabled={!isSending && !canSend}
              className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
            >
              {isSending ? (
                <span
                  aria-hidden="true"
                  className="size-4 rounded-sm bg-current"
                />
              ) : (
                <Send aria-hidden="true" className="size-4" />
              )}
            </button>
          </form>
        </div>
        <p className="mt-1.5 px-1 text-center text-[11px] leading-4 text-muted-foreground">
          Pressione Enter ↵ para enviar, Shift + Enter para adicionar uma linha.
          O modelo Omnia-v4 pode ocasionalmente produzir fatos imprecisos.
        </p>
      </div>
    </footer>
  );
}

export default ChatInput;
