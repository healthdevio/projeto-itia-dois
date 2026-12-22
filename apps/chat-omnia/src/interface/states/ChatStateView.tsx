import StatusBadge from '../components/StatusBadge';
import LoadingIndicator from '../components/LoadingIndicator';
import type { ChatViewState } from '../../types/chat-contracts';

interface ChatStateViewProps {
  state: ChatViewState;
  /** Quantidade de mensagens já presentes no histórico da conversa. */
  mensagensCount: number;
  errorMessage?: string;
  onRetry?: () => void;
  retryWarning?: string;
  showLoadingIndicator?: boolean;
  welcomeMessage?: string;
}

function ChatStateView({
  state,
  mensagensCount,
  errorMessage,
  onRetry,
  retryWarning,
  showLoadingIndicator = true,
  welcomeMessage = 'Olá, como posso ajudar hoje?',
}: ChatStateViewProps) {
  const comHistorico = mensagensCount > 0;

  if (state === 'greeting' && comHistorico) return null;
  if (state === 'idle' || state === 'success' || state === 'cancelled') {
    return null;
  }

  const classes = comHistorico
    ? 'flex shrink-0 items-center justify-center px-4 py-2'
    : 'flex flex-1 items-center justify-center px-4';

  if (state === 'greeting') {
    return (
      <div className={`${classes} flex-col gap-1 text-center`}>
        <StatusBadge />
        <p className="text-sm font-semibold text-foreground">
          {welcomeMessage}
        </p>
        <p className="text-xs text-muted-foreground">
          Faça uma pergunta ou descreva uma tarefa.
        </p>
      </div>
    );
  }

  if (state === 'streaming') {
    if (!showLoadingIndicator) return null;
    return (
      <div
        className={classes}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <span className="sr-only">Omnia está respondendo.</span>
        <LoadingIndicator />
      </div>
    );
  }

  return (
    <div className={`${classes} flex-col gap-2`}>
      <p role="alert" className="text-center text-sm text-destructive">
        {errorMessage ?? 'Não foi possível concluir a resposta.'}
      </p>
      {retryWarning ? (
        <p className="max-w-md text-center text-xs text-muted-foreground">
          {retryWarning}
        </p>
      ) : null}
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="min-h-11 rounded-md border border-border bg-surface-elevated px-4 py-2 text-sm font-medium text-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          Tentar novamente
        </button>
      ) : null}
    </div>
  );
}

export default ChatStateView;
