import { useRef, useState } from 'react';
import { Send } from 'lucide-react';

interface ChatInputProps {
  onSendMessage: (message: string) => void;
  isSending?: boolean;
}

function ChatInput({ onSendMessage, isSending = false }: ChatInputProps) {
  const [value, setValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const canSend = value.trim().length > 0 && !isSending;

  const sendMessage = () => {
    if (!canSend) return;

    onSendMessage(value);
    setValue('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
  };

  return (
    <footer className="shrink-0 border-t p-3">
      <div className="flex min-w-0 items-end gap-2">
        <textarea
          ref={textareaRef}
          rows={1}
          placeholder="Digite uma mensagem"
          aria-label="Digite uma mensagem"
          className="min-h-11 max-h-24 min-w-0 flex-1 resize-none overflow-y-auto rounded-md border px-3 py-2 text-base leading-5 outline-none [overflow-wrap:anywhere] focus:ring-2 md:text-sm"
          value={value}
          disabled={isSending}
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
        <button
          type="button"
          aria-label="Enviar mensagem"
          title="Enviar mensagem"
          disabled={!canSend}
          onClick={sendMessage}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send aria-hidden="true" className="size-5" />
        </button>
      </div>
    </footer>
  );
}

export default ChatInput;
