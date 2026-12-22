import { Maximize2, Minimize2, Moon, Sun, X } from 'lucide-react';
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
  title?: string;
  description?: string;
}

function ChatHeader({
  isExpanded,
  onToggleExpanded,
  onClose,
  panelId,
  newConversation,
  theme,
  onToggleTheme,
  title = 'Chat Omnia',
  description = 'Seu assistente de IA',
}: ChatHeaderProps) {
  const isDark = theme === 'dark';

  return (
    <header className="border-b border-border bg-background text-foreground">
      <div className="flex items-center justify-between gap-2 px-3 py-2 md:px-4 md:py-3">
        <div className="flex min-w-0 items-center gap-2">
          <div className="min-w-0">
            <h1
              id="chat-title"
              className="truncate text-xs font-bold tracking-wider uppercase md:text-sm"
            >
              {title}
            </h1>
            <p className="truncate text-[11px] text-muted-foreground">
              {description}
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
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-md border border-border bg-surface-subtle px-3 py-1.5 text-xs font-medium text-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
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
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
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
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background md:hidden"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
          <button
            type="button"
            onClick={onToggleExpanded}
            aria-label={isExpanded ? 'Minimizar chat' : 'Expandir chat'}
            aria-expanded={isExpanded}
            aria-controls={panelId}
            className="hidden size-11 shrink-0 items-center justify-center rounded-md text-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background md:inline-flex"
          >
            {isExpanded ? (
              <Minimize2 aria-hidden="true" className="size-4" />
            ) : (
              <Maximize2 aria-hidden="true" className="size-4" />
            )}
          </button>
        </div>
      </div>
      {newConversation.error ? (
        <p
          role="alert"
          className="border-t border-border bg-destructive/10 px-4 py-2 text-xs font-medium text-destructive"
        >
          {newConversation.error}
        </p>
      ) : null}
    </header>
  );
}

export default ChatHeader;
