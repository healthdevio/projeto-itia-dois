import { useId } from 'react';
import { ChevronDown } from 'lucide-react';
import LoadingIndicator from '../components/LoadingIndicator';
import type { LoadedData } from '../../hooks/useChatData';
import type { Conversation } from '../../types/chat-contracts';
import HistoryItem from './HistoryItem';

interface HistoryPanelProps {
  data: LoadedData<Conversation>;
  isOpen: boolean;
  onToggle: () => void;
  onRetry: () => void;
}

function HistoryPanel({ data, isOpen, onToggle, onRetry }: HistoryPanelProps) {
  const panelId = useId();

  if (data.status === 'ready' && data.items.length === 0) {
    return (
      <section
        aria-label="Histórico de conversas"
        role="status"
        aria-live="polite"
      >
        <p className="sr-only">Nenhuma conversa anterior.</p>
      </section>
    );
  }

  return (
    <>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={onToggle}
        className="flex min-h-9 w-full shrink-0 items-center justify-between border-t px-3 py-1 text-left text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground xl:hidden"
      >
        <span>
          {isOpen
            ? 'Voltar às mensagens'
            : `Histórico${data.status === 'ready' ? ` (${data.items.length})` : ''}`}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`size-4 transition-transform ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>
      <aside
        id={panelId}
        aria-label="Histórico de conversas"
        role={
          data.status === 'loading'
            ? 'status'
            : data.status === 'error'
              ? 'alert'
              : undefined
        }
        className={`${isOpen ? 'block min-h-0 flex-1' : 'hidden'} w-full overflow-y-auto p-2 xl:block xl:h-full xl:w-2/5 xl:max-w-48 xl:flex-none xl:border-l xl:p-3`}
      >
        {data.status === 'loading' ? (
          <div className="flex items-center justify-center">
            <span className="sr-only">Carregando histórico.</span>
            <LoadingIndicator />
          </div>
        ) : data.status === 'error' ? (
          <div className="flex flex-col items-start gap-2">
            <p className="text-xs text-destructive">
              Não foi possível carregar o histórico.
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="min-h-9 rounded border px-3 text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-foreground"
            >
              Tentar novamente
            </button>
          </div>
        ) : (
          <>
            <h2 className="mb-1 text-xs font-semibold xl:mb-2">Histórico</h2>
            <ol className="flex flex-col gap-2">
              {data.items.map((conversation) => (
                <HistoryItem
                  key={conversation.id}
                  conversation={conversation}
                />
              ))}
            </ol>
          </>
        )}
      </aside>
    </>
  );
}

export default HistoryPanel;
