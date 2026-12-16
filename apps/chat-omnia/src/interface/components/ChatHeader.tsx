import { X } from 'lucide-react';

export interface NewConversationControl {
  onStart: () => void;
  isStarting: boolean;
  error?: string;
}

interface ChatHeaderProps {
  isExpanded: boolean;
  onToggleExpanded: () => void;
  onClose: () => void;
  panelId: string;
  newConversation: NewConversationControl;
}

function ChatHeader({
  isExpanded,
  onToggleExpanded,
  onClose,
  panelId,
  newConversation,
}: ChatHeaderProps) {
  return (
    <header className="border-b">
      <div className="flex items-center justify-between gap-2 px-3 py-2 md:px-4 md:py-3">
        <div className="flex min-w-0 items-center gap-2">
          <h1 id="chat-title" className="shrink-0 text-sm font-semibold">
            Chat Omnia
          </h1>
          <button
            type="button"
            onClick={() => {
              if (!newConversation.isStarting) newConversation.onStart();
            }}
            aria-disabled={newConversation.isStarting}
            aria-busy={newConversation.isStarting}
            aria-label="Iniciar nova conversa"
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-md border px-3 py-1.5 text-xs font-medium outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          >
            {newConversation.isStarting ? 'Iniciando...' : 'Nova conversa'}
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar chat Omnia"
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-md outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background md:hidden"
        >
          <X aria-hidden="true" className="size-5" />
        </button>
        <button
          type="button"
          onClick={onToggleExpanded}
          aria-label={isExpanded ? 'Minimizar chat' : 'Expandir chat'}
          aria-expanded={isExpanded}
          aria-controls={panelId}
          className="hidden size-11 shrink-0 items-center justify-center rounded-md outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background md:inline-flex"
        >
          <span aria-hidden="true">{isExpanded ? '×' : '+'}</span>
        </button>
      </div>
      {newConversation.error ? (
        <p role="alert" className="px-4 pb-3 text-xs text-destructive">
          {newConversation.error}
        </p>
      ) : null}
    </header>
  );
}

export default ChatHeader;
