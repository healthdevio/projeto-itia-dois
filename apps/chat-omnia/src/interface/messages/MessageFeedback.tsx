import { ThumbsDown, ThumbsUp } from 'lucide-react';

import type {
  FeedbackRating,
  MessageFeedbackState,
} from '../../hooks/useMessageFeedback';

interface MessageFeedbackProps {
  state: MessageFeedbackState;
  onSelect: (rating: FeedbackRating) => void;
}

/** Controles visuais de avaliação de uma resposta da IA. */
function MessageFeedback({ state, onSelect }: MessageFeedbackProps) {
  const isSubmitting = state.status === 'submitting';
  const isLocked = isSubmitting || state.status === 'submitted';

  const classeBotao = (selecionado: boolean, rating: FeedbackRating) => {
    const base =
      'inline-flex size-11 items-center justify-center rounded outline-none transition-colors duration-150 active:scale-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background aria-disabled:cursor-not-allowed aria-disabled:opacity-50';
    const destaque =
      rating === 'positive'
        ? 'bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-white dark:hover:bg-emerald-400'
        : 'bg-rose-600 text-white hover:bg-rose-700 dark:bg-rose-500 dark:text-white dark:hover:bg-rose-400';
    return `${base} ${selecionado ? destaque : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'}`;
  };

  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      <button
        type="button"
        onClick={() => onSelect('positive')}
        aria-disabled={isLocked}
        aria-label="Avaliar resposta como positiva"
        aria-pressed={state.rating === 'positive'}
        className={classeBotao(state.rating === 'positive', 'positive')}
      >
        <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => onSelect('negative')}
        aria-disabled={isLocked}
        aria-label="Avaliar resposta como negativa"
        aria-pressed={state.rating === 'negative'}
        className={classeBotao(state.rating === 'negative', 'negative')}
      >
        <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {isSubmitting ? (
        <span role="status" className="text-xs text-muted-foreground">
          Registrando avaliação...
        </span>
      ) : null}
      {state.status === 'submitted' ? (
        <span role="status" className="text-xs text-muted-foreground">
          Avaliação registrada.
        </span>
      ) : null}
      {state.status === 'error' && state.error ? (
        <p role="alert" className="w-full text-xs text-destructive">
          {state.error}
        </p>
      ) : null}
    </div>
  );
}

export default MessageFeedback;
