import { Moon, Sun, X } from 'lucide-react';
import type { ThemeMode } from '../../hooks/useTheme';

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
  theme?: ThemeMode;
  onToggleTheme?: () => void;
}

function ChatHeader({
  isExpanded,
  onToggleExpanded,
  onClose,
  panelId,
  newConversation,
  theme,
  onToggleTheme,
}: ChatHeaderProps) {
  const isDark = theme === 'dark';

  return (
    <header
      style={{ backgroundImage: 'var(--widget-gradient)' }}
      className="border-b border-white/15 text-white"
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2 md:px-4 md:py-3">
        <div className="flex min-w-0 items-center gap-2">
          <div className="min-w-0">
            <h1
              id="chat-title"
              className="truncate text-xs font-bold tracking-wider uppercase md:text-sm"
            >
              CHAT OMNIA
            </h1>
            <p className="truncate text-[11px] text-white/85">
              Seu assistente de IA
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!newConversation.isStarting) newConversation.onStart();
            }}
            aria-disabled={newConversation.isStarting}
            aria-busy={newConversation.isStarting}
            aria-label="Iniciar nova conversa"
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-md border border-white/25 bg-white/15 px-3 py-1.5 text-xs font-medium text-white outline-none transition-colors hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-transparent aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          >
            {newConversation.isStarting ? 'Iniciando...' : 'Nova conversa'}
          </button>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {onToggleTheme ? (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={
                isDark
                  ? 'Alternar para modo claro'
                  : 'Alternar para modo escuro'
              }
              title={isDark ? 'Modo claro' : 'Modo escuro'}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-white outline-none transition-colors hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-transparent"
            >
              {isDark ? (
                <Sun aria-hidden="true" className="size-4" />
              ) : (
                <Moon aria-hidden="true" className="size-4" />
              )}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar chat Omnia"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-white outline-none transition-colors hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-transparent md:hidden"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
          <button
            type="button"
            onClick={onToggleExpanded}
            aria-label={isExpanded ? 'Minimizar chat' : 'Expandir chat'}
            aria-expanded={isExpanded}
            aria-controls={panelId}
            className="hidden size-11 shrink-0 items-center justify-center rounded-md text-white outline-none transition-colors hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-transparent md:inline-flex"
          >
            <span aria-hidden="true">{isExpanded ? '×' : '+'}</span>
          </button>
        </div>
      </div>
      {newConversation.error ? (
        <p
          role="alert"
          className="bg-black/25 px-4 pb-3 pt-1 text-xs font-medium text-white"
        >
          {newConversation.error}
        </p>
      ) : null}
    </header>
  );
}

export default ChatHeader;
