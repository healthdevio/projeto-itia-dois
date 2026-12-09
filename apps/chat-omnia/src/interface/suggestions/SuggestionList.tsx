import LoadingIndicator from '../components/LoadingIndicator';
import type { LoadedData } from '../../hooks/useChatData';
import type { Suggestion } from '../../types/chat-contracts';

interface SuggestionListProps {
  data: LoadedData<Suggestion>;
  onSelect: (suggestion: Suggestion) => void;
  onRetry: () => void;
}

/**
 * Apresenta sugestões do Back-end. Não decide o que a sugestão faz: apenas
 * expõe `onSelect`. Texto do contrato é renderizado como texto, nunca HTML.
 */
function SuggestionList({ data, onSelect, onRetry }: SuggestionListProps) {
  if (data.status === 'loading') {
    return (
      <section role="status" className="shrink-0 border-t px-3 py-2">
        <span className="sr-only">Carregando sugestões.</span>
        <LoadingIndicator />
      </section>
    );
  }

  if (data.status === 'error') {
    return (
      <section
        role="alert"
        aria-live="assertive"
        className="shrink-0 border-t px-3 py-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-destructive">
            Não foi possível carregar as sugestões.
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="min-h-9 rounded border px-3 text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-foreground"
          >
            Tentar novamente
          </button>
        </div>
      </section>
    );
  }

  if (data.items.length === 0) return null;

  return (
    <section
      aria-label="Sugestões"
      className="max-h-24 shrink-0 overflow-y-auto border-t px-2 py-1 xl:px-3 xl:py-2"
    >
      <ul className="flex flex-wrap gap-1 xl:gap-2">
        {data.items.map((suggestion) => (
          <li key={suggestion.suggestion_id} className="min-w-0 max-w-full">
            <button
              type="button"
              onClick={() => onSelect(suggestion)}
              aria-label={`Enviar sugestão: ${suggestion.text}`}
              className="min-h-9 max-w-full break-words [overflow-wrap:anywhere] rounded-full border px-2 py-1 text-[11px] outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background xl:min-h-11 xl:px-3 xl:text-xs"
            >
              {suggestion.text}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default SuggestionList;
