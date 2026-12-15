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
  selectedConversationId?: string;
  onSelectConversation?: (conversationId: string) => void;
}

function HistoryPanel({
  data,
  isOpen,
  onToggle,
  onRetry,
  selectedConversationId,
  onSelectConversation,
}: HistoryPanelProps) {
  const panelId = useId();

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
        className={`${isOpen ? 'block min-h-0 flex-1' : 'hidden'} w-full overflow-y-auto p-2 xl:block xl:h-full xl:w-2/5 xl:max-w-48 xl:flex-none xl:border-l xl:p-3`}
      >
        {data.status === 'loading' ? (
          <div role="status" className="flex items-center justify-center">
            <span className="sr-only">Carregando histórico.</span>
            <LoadingIndicator />
          </div>
        ) : data.status === 'error' ? (
          <div role="alert" className="flex flex-col items-start gap-2">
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
        ) : data.items.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Nenhuma conversa anterior.
          </p>
        ) : (
          <>
            <h2 className="mb-1 text-xs font-semibold xl:mb-2">Histórico</h2>
            <ol className="flex flex-col gap-2">
              {data.items.map((conversation) => (
                <HistoryItem
                  key={conversation.id}
                  conversation={conversation}
                  isSelected={conversation.id === selectedConversationId}
                  onSelect={onSelectConversation}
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
