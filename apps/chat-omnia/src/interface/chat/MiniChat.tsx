import { useState } from 'react';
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
import type { Conversation, Suggestion } from '../../types/chat-contracts';

interface MiniChatProps {
  isExpanded: boolean;
  onToggleExpanded: () => void;
  onClose: () => void;
  messages: ChatMessage[];
  onSendMessage: (message: MessageProps) => void;
  state: 'greeting' | 'idle' | 'thinking' | 'error';
  suggestions: LoadedData<Suggestion>;
  onSelectSuggestion: (suggestion: Suggestion) => void;
  history: LoadedData<Conversation>;
  newConversation: NewConversationControl;
  feedbackStates: Record<string, MessageFeedbackState>;
  onFeedback: (messageId: string, rating: FeedbackRating) => void;
}

function MiniChat({
  isExpanded,
  onToggleExpanded,
  onClose,
  messages,
  onSendMessage,
  state,
  suggestions,
  onSelectSuggestion,
  history,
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
    <section className="fixed inset-0 z-40 flex h-[100dvh] w-screen flex-col overflow-hidden border-0 bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] shadow-none md:inset-x-auto md:top-auto md:right-4 md:bottom-[calc(5rem+env(safe-area-inset-bottom))] md:h-96 md:max-h-[calc(100dvh-7rem-env(safe-area-inset-bottom))] md:w-80 md:rounded-lg md:border md:pt-0 md:pr-0 md:pb-0 md:pl-0 md:shadow-lg">
      <ChatHeader
        isExpanded={isExpanded}
        onToggleExpanded={onToggleExpanded}
        onClose={onClose}
        newConversation={newConversation}
      />
      <ChatStateView state={state} mensagensCount={messages.length} />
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
          />
        </div>
      </div>
      <SuggestionList data={suggestions} onSelect={onSelectSuggestion} />
      <ChatInput
        onSendMessage={handleSendMessage}
        isSending={state === 'thinking'}
      />
    </section>
  );
}

export default MiniChat;
