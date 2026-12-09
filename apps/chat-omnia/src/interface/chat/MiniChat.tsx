import { useState, type RefObject } from 'react';
import ChatHeader, {
  type NewConversationControl,
} from '../components/ChatHeader';
import ChatInput from '../components/ChatInput';
import HistoryPanel from '../history/HistoryPanel';
import MessageList from '../messages/MessageList';
import type { ChatMessage, MessageProps } from '../messages/MessageItem';
import ChatStateView from '../states/ChatStateView';
import SuggestionList from '../suggestions/SuggestionList';
import type { LoadedData } from '../../hooks/useChatData';
import type {
  FeedbackRating,
  MessageFeedbackState,
} from '../../hooks/useMessageFeedback';
import type {
  ChatViewState,
  Conversation,
  Suggestion,
} from '../../types/chat-contracts';

interface MiniChatProps {
  isExpanded: boolean;
  onToggleExpanded: () => void;
  onClose: () => void;
  panelId: string;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  messages: ChatMessage[];
  onSendMessage: (message: MessageProps) => void;
  state: ChatViewState;
  errorMessage?: string;
  onRetry?: () => void;
  retryWarning?: string;
  suggestions: LoadedData<Suggestion>;
  onSelectSuggestion: (suggestion: Suggestion) => void;
  onRetrySuggestions: () => void;
  history: LoadedData<Conversation>;
  onRetryHistory: () => void;
  newConversation: NewConversationControl;
  feedbackStates: Record<string, MessageFeedbackState>;
  onFeedback: (messageId: string, rating: FeedbackRating) => void;
}

function MiniChat({
  isExpanded,
  onToggleExpanded,
  onClose,
  panelId,
  inputRef,
  messages,
  onSendMessage,
  state,
  errorMessage,
  onRetry,
  retryWarning,
  suggestions,
  onSelectSuggestion,
  onRetrySuggestions,
  history,
  onRetryHistory,
  newConversation,
  feedbackStates,
  onFeedback,
}: MiniChatProps) {
  const handleSendMessage = (content: string) => {
    onSendMessage({ content, author: 'user' });
  };
  const quickRepliesKey = JSON.stringify([
    suggestions.status,
    suggestions.items.map(({ suggestion_id, text }) => [suggestion_id, text]),
  ]);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);

  return (
    <section
      role="dialog"
      aria-labelledby="chat-title"
      className="fixed inset-0 z-40 flex h-[100dvh] w-screen flex-col overflow-hidden border-0 bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] shadow-none md:inset-x-auto md:top-auto md:right-4 md:bottom-[calc(5rem+env(safe-area-inset-bottom))] md:h-96 md:max-h-[calc(100dvh-7rem-env(safe-area-inset-bottom))] md:w-80 md:rounded-lg md:border md:pt-0 md:pr-0 md:pb-0 md:pl-0 md:shadow-lg"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <ChatHeader
        isExpanded={isExpanded}
        onToggleExpanded={onToggleExpanded}
        onClose={onClose}
        panelId={panelId}
        newConversation={newConversation}
      />
      <ChatStateView
        state={state}
        mensagensCount={messages.length}
        errorMessage={errorMessage}
        onRetry={onRetry}
        retryWarning={retryWarning}
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <MessageList
          className={isHistoryOpen ? 'hidden xl:block' : undefined}
          messages={messages}
          feedbackStates={feedbackStates}
          onFeedback={onFeedback}
          quickRepliesKey={quickRepliesKey}
        />
        <div
          className={`${isHistoryOpen ? 'min-h-0 flex-1' : 'shrink-0'} flex min-h-0 flex-col xl:hidden`}
        >
          <HistoryPanel
            data={history}
            isOpen={isHistoryOpen}
            onToggle={() => setIsHistoryOpen((open) => !open)}
            onRetry={onRetryHistory}
          />
        </div>
      </div>
      <SuggestionList
        data={suggestions}
        onSelect={onSelectSuggestion}
        onRetry={onRetrySuggestions}
      />
      <ChatInput
        textareaRef={inputRef}
        onSendMessage={handleSendMessage}
        isSending={state === 'streaming' || newConversation.isStarting}
      />
    </section>
  );
}

export default MiniChat;
