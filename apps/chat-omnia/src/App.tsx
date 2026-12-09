import { useEffect, useRef, useState } from 'react';

import FloatingChatButton from './interface/chat/FloatingChatButton';
import MiniChat from './interface/chat/MiniChat';
import ExpandedChat from './interface/chat/ExpandedChat';
import type { NewConversationControl } from './interface/components/ChatHeader';
import type {
  ChatMessage,
  MessageProps,
} from './interface/messages/MessageItem';
import {
  appendAssistantDelta,
  ensureAssistantMessage,
} from './interface/messages/streamed-message';
import { useChatData } from './hooks/useChatData';
import { useMessageFeedback } from './hooks/useMessageFeedback';
import { useNewConversation } from './hooks/useNewConversation';
import { createChatDataSource } from './transport/createChatDataSource';
import type {
  ChatRequest,
  ChatViewState,
  Conversation,
  ConversationMessage,
  ConversationState,
  Suggestion,
} from './types/chat-contracts';

const chatDataSource = createChatDataSource();

function stateFromConversation(state: ConversationState): ChatViewState {
  switch (state) {
    case 'idle':
      return 'greeting';
    case 'streaming':
      return 'streaming';
    case 'success':
      return 'success';
    case 'error':
      return 'error';
  }
}

function toChatMessage(message: ConversationMessage): ChatMessage {
  return {
    message_id: message.message_id,
    content: message.message,
    author: message.role === 'user' ? 'user' : 'omnia',
    date: message.date,
  };
}

function createClientId(prefix: string): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function App() {
  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [state, setState] = useState<ChatViewState | null>(null);
  const [activeConversation, setActiveConversation] =
    useState<Conversation | null>(null);
  const activeRequestRef = useRef<AbortController | null>(null);
  const isRotatingConversationRef = useRef(false);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);
  const wasOpenRef = useRef(false);

  const chatData = useChatData(chatDataSource);
  const newConversation = useNewConversation(chatDataSource);
  const messageFeedback = useMessageFeedback();

  const currentConversation = activeConversation ?? chatData.activeConversation;
  const currentMessages =
    messages ??
    (chatData.activeConversation
      ? chatData.activeConversation.messages.map(toChatMessage)
      : []);
  const currentState =
    state ??
    (chatData.activeConversation
      ? stateFromConversation(chatData.activeConversation.state)
      : 'greeting');

  useEffect(() => {
    return () => {
      activeRequestRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      chatInputRef.current?.focus();
    } else if (wasOpenRef.current) {
      launcherRef.current?.focus();
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, isExpanded]);

  const toggleChat = () => {
    setIsOpen((prev) => !prev);
  };

  const handleSendMessage = async (message: MessageProps) => {
    const trimmedContent = message.content.trim();
    if (
      !trimmedContent ||
      activeRequestRef.current ||
      isRotatingConversationRef.current
    ) {
      return;
    }

    const abortController = new AbortController();
    activeRequestRef.current = abortController;

    const messageId = createClientId('msg');
    const requestId = createClientId('req');

    const userMessage: ChatMessage = {
      message_id: messageId,
      content: trimmedContent,
      author: 'user',
    };
    const assistantMessageId = `${messageId}-ai`;

    setMessages((prev) => [...(prev ?? currentMessages), userMessage]);
    setState(stateFromConversation('streaming'));

    const payload: ChatRequest = {
      request_id: requestId,
      conversation_id: currentConversation?.id,
      message_id: messageId,
      message: trimmedContent,
      origin: 'frontend',
    };

    try {
      const response = await chatDataSource.sendMessageStreaming(
        payload,
        (event) => {
          if (
            abortController.signal.aborted ||
            activeRequestRef.current !== abortController
          ) {
            return;
          }

          if (event.event === 'message.started') {
            setMessages((prev) =>
              ensureAssistantMessage(prev ?? [], assistantMessageId),
            );
            setActiveConversation((prev) => {
              const base = prev ?? chatData.activeConversation;
              return base
                ? {
                    ...base,
                    id: event.data.conversation_id,
                    state: 'streaming',
                  }
                : null;
            });
          } else if (event.event === 'message.delta') {
            setMessages((prev) =>
              appendAssistantDelta(
                prev ?? [],
                assistantMessageId,
                event.data.delta,
              ),
            );
          } else if (event.event === 'message.error') {
            setState(stateFromConversation('error'));
          }
        },
        abortController.signal,
      );

      if (abortController.signal.aborted) return;

      setMessages((prev) =>
        (prev ?? []).map((item) =>
          item.message_id === assistantMessageId
            ? { ...item, content: response.ai_response }
            : item,
        ),
      );
      setState(stateFromConversation(response.state));
      chatData.updateSuggestions(response.suggestions);
      setActiveConversation((prev) => {
        const base = prev ?? chatData.activeConversation;
        return base
          ? { ...base, id: response.conversation_id, state: response.state }
          : null;
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        return;
      }
      setState(stateFromConversation('error'));
    } finally {
      if (activeRequestRef.current === abortController) {
        activeRequestRef.current = null;
      }
    }
  };

  const onSendMessage = (message: MessageProps) => {
    void handleSendMessage(message);
  };

  const closeChat = () => {
    setIsOpen(false);
  };

  const handleStartNewConversation = async () => {
    if (isRotatingConversationRef.current) return;
    isRotatingConversationRef.current = true;

    const interruptedRequest = activeRequestRef.current;
    interruptedRequest?.abort();
    activeRequestRef.current = null;
    if (interruptedRequest) setState(stateFromConversation('error'));

    try {
      const conversation = await newConversation.startNewConversation();
      if (!conversation) return;

      setActiveConversation(conversation);
      setMessages([]);
      setState(stateFromConversation(conversation.state));
      messageFeedback.clear();
      void chatData.reloadHistory();
    } finally {
      isRotatingConversationRef.current = false;
    }
  };

  const newConversationControl: NewConversationControl = {
    onStart: () => {
      void handleStartNewConversation();
    },
    isStarting: newConversation.status === 'starting',
    error: newConversation.error,
  };

  const handleSelectSuggestion = (suggestion: Suggestion) => {
    onSendMessage({ content: suggestion.text, author: 'user' });
  };

  const onToggleExpanded = () => {
    setIsExpanded((prev) => !prev);
  };

  return (
    <div>
      <div id="chat-panel" hidden={!isOpen}>
        {isOpen ? (
          isExpanded ? (
            <ExpandedChat
              key={currentConversation?.id ?? 'conversa-inicial'}
              isExpanded={isExpanded}
              onToggleExpanded={onToggleExpanded}
              onClose={closeChat}
              panelId="chat-panel"
              inputRef={chatInputRef}
              messages={currentMessages}
              onSendMessage={onSendMessage}
              state={currentState}
              suggestions={chatData.suggestions}
              onSelectSuggestion={handleSelectSuggestion}
              history={chatData.history}
              newConversation={newConversationControl}
              feedbackStates={messageFeedback.states}
              onFeedback={messageFeedback.select}
            />
          ) : (
            <MiniChat
              key={currentConversation?.id ?? 'conversa-inicial'}
              isExpanded={isExpanded}
              onToggleExpanded={onToggleExpanded}
              onClose={closeChat}
              panelId="chat-panel"
              inputRef={chatInputRef}
              messages={currentMessages}
              onSendMessage={onSendMessage}
              state={currentState}
              suggestions={chatData.suggestions}
              onSelectSuggestion={handleSelectSuggestion}
              history={chatData.history}
              newConversation={newConversationControl}
              feedbackStates={messageFeedback.states}
              onFeedback={messageFeedback.select}
            />
          )
        ) : null}
      </div>
      <FloatingChatButton
        ref={launcherRef}
        isOpen={isOpen}
        onClick={toggleChat}
        panelId="chat-panel"
      />
    </div>
  );
}

export default App;
