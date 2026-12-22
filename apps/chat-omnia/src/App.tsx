import { useEffect, useRef, useState } from 'react';

import { parentOrigin } from './embed/credential';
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
  removeEmptyAssistantMessage,
  markAssistantMessageIncomplete,
} from './interface/messages/streamed-message';
import { useChatData } from './hooks/useChatData';
import { useMessageFeedback } from './hooks/useMessageFeedback';
import { useNewConversation } from './hooks/useNewConversation';
import { usePublicAgentConfig } from './hooks/usePublicAgentConfig';
import { useTheme } from './hooks/useTheme';
import { createChatDataSource } from './transport/createChatDataSource';
import {
  EMBED_EXPANDED_MESSAGE,
  notifyHostClose,
  readEmbedMode,
  readEmbedTitle,
} from './embed/embed-mode';
import type {
  ChatRequest,
  ChatViewState,
  Conversation,
  ConversationMessage,
  ConversationState,
  Suggestion,
} from './types/chat-contracts';
import type { PublicAgentConfig } from '../../packages/sdk/src/agent-config';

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

interface AppProps {
  initialAgentConfig?: PublicAgentConfig;
}

function App({ initialAgentConfig }: AppProps = {}) {
  const [embedMode] = useState(() =>
    typeof window === 'undefined'
      ? { enabled: false, theme: null, desktopLayout: false }
      : readEmbedMode(window.location.search),
  );
  const [isOpen, setIsOpen] = useState(embedMode.enabled);
  const [isExpanded, setIsExpanded] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [state, setState] = useState<ChatViewState | null>(null);
  const [activeConversation, setActiveConversation] =
    useState<Conversation | null>(null);
  const [streamError, setStreamError] = useState<string | undefined>();
  const [retryContent, setRetryContent] = useState<string | null>(null);
  const activeRequestRef = useRef<AbortController | null>(null);
  const activeMessageRef = useRef<{
    assistantMessageId: string;
    content: string;
  } | null>(null);
  const isRotatingConversationRef = useRef(false);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);
  const wasOpenRef = useRef(false);

  const publicConfig = usePublicAgentConfig(initialAgentConfig);
  const { theme, toggleTheme } = useTheme(publicConfig.theme);
  const chatData = useChatData(chatDataSource);
  const newConversation = useNewConversation(chatDataSource);
  const messageFeedback = useMessageFeedback();
  const explicitTitle =
    embedMode.enabled && typeof window !== 'undefined'
      ? readEmbedTitle(window.location.search)
      : null;
  const headerTitle = explicitTitle ?? publicConfig.widgetTitle;

  const currentConversation = activeConversation ?? chatData.activeConversation;
  const currentMessages =
    messages ??
    (currentConversation
      ? currentConversation.messages.map(toChatMessage)
      : []);
  const currentState =
    state ??
    (currentConversation
      ? stateFromConversation(currentConversation.state)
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

  useEffect(() => {
    if (!embedMode.enabled || isOpen) return;
    notifyHostClose(window.parent === window ? null : window.parent);
  }, [embedMode.enabled, isOpen]);

  useEffect(() => {
    if (!embedMode.enabled || window.parent === window) return;
    window.parent.postMessage(
      { type: EMBED_EXPANDED_MESSAGE, expanded: isExpanded },
      parentOrigin() ?? '*',
    );
  }, [embedMode.enabled, isExpanded]);

  const toggleChat = () => {
    if (isOpen) {
      closeChat();
    } else {
      setIsOpen(true);
    }
  };

  const interruptActiveRequest = () => {
    const controller = activeRequestRef.current;
    const activeMessage = activeMessageRef.current;
    if (!controller) return;

    controller.abort();
    activeRequestRef.current = null;
    activeMessageRef.current = null;
    if (activeMessage) {
      setMessages((previous) =>
        removeEmptyAssistantMessage(
          previous ?? [],
          activeMessage.assistantMessageId,
        ),
      );
      setState('cancelled');
      setStreamError(undefined);
      setRetryContent(null);
    }
  };

  const closeChat = () => {
    interruptActiveRequest();
    setIsOpen(false);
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
    const sentAt = new Date().toISOString();

    const userMessage: ChatMessage = {
      message_id: messageId,
      content: trimmedContent,
      author: 'user',
      date: sentAt,
    };
    const assistantMessageId = `${messageId}-ai`;
    activeMessageRef.current = { assistantMessageId, content: trimmedContent };

    setMessages((prev) => [...(prev ?? currentMessages), userMessage]);
    setState(stateFromConversation('streaming'));
    setStreamError(undefined);
    setRetryContent(null);

    const payload: ChatRequest = {
      request_id: requestId,
      conversation_id: currentConversation?.id,
      message_id: messageId,
      message: trimmedContent,
      date: sentAt,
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
              ensureAssistantMessage(
                prev ?? [],
                assistantMessageId,
                new Date().toISOString(),
              ),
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
      setStreamError(undefined);
      setRetryContent(null);
      chatData.updateSuggestions(response.suggestions);
      setActiveConversation((prev) => {
        const base = prev ?? chatData.activeConversation;
        return base
          ? { ...base, id: response.conversation_id, state: response.state }
          : null;
      });
    } catch (error) {
      if (
        abortController.signal.aborted ||
        (error instanceof Error && error.name === 'AbortError')
      ) {
        return;
      }
      setMessages((previous) =>
        markAssistantMessageIncomplete(previous ?? [], assistantMessageId),
      );
      setState(stateFromConversation('error'));
      setStreamError(
        error instanceof Error &&
          error.name === 'SseMessageError' &&
          error.message.trim()
          ? error.message
          : 'Não foi possível concluir a resposta.',
      );
      setRetryContent(trimmedContent);
    } finally {
      if (activeRequestRef.current === abortController) {
        activeRequestRef.current = null;
        activeMessageRef.current = null;
      }
    }
  };

  const onSendMessage = (message: MessageProps) => {
    void handleSendMessage(message);
  };

  const handleStartNewConversation = async () => {
    if (isRotatingConversationRef.current) return;
    isRotatingConversationRef.current = true;

    interruptActiveRequest();

    try {
      const conversation = await newConversation.startNewConversation();
      if (!conversation) return;

      setActiveConversation(conversation);
      setMessages([]);
      setState(stateFromConversation(conversation.state));
      setStreamError(undefined);
      setRetryContent(null);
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

  const handleRetry = () => {
    if (retryContent === null) return;
    onSendMessage({ content: retryContent, author: 'user' });
  };

  const onToggleExpanded = () => {
    setIsExpanded((prev) => !prev);
  };

  const handleSelectConversation = (conversationId: string) => {
    if (!conversationId) return;

    interruptActiveRequest();

    const fromHistory =
      chatData.history.status === 'ready'
        ? chatData.history.items.find((item) => item.id === conversationId)
        : undefined;

    const target =
      fromHistory ??
      (currentConversation?.id === conversationId
        ? currentConversation
        : undefined);

    if (!target) return;

    setActiveConversation(target);
    setMessages(target.messages.map(toChatMessage));
    setState(stateFromConversation(target.state));
    setStreamError(undefined);
    setRetryContent(null);
    messageFeedback.clear();
  };

  return (
    <div data-embed-layout={embedMode.desktopLayout ? 'desktop' : undefined}>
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
              onStopGeneration={interruptActiveRequest}
              errorMessage={streamError}
              onRetry={retryContent === null ? undefined : handleRetry}
              retryWarning={
                retryContent === null
                  ? undefined
                  : 'Tentar novamente envia uma nova mensagem. A tentativa anterior pode já ter sido registrada.'
              }
              suggestions={chatData.suggestions}
              onSelectSuggestion={handleSelectSuggestion}
              onRetrySuggestions={chatData.reloadSuggestions}
              history={chatData.history}
              onRetryHistory={chatData.reloadHistory}
              newConversation={newConversationControl}
              feedbackStates={messageFeedback.states}
              onFeedback={messageFeedback.select}
              selectedConversationId={currentConversation?.id}
              onSelectConversation={handleSelectConversation}
              theme={theme}
              onToggleTheme={toggleTheme}
              title={headerTitle}
              description={publicConfig.description}
              welcomeMessage={publicConfig.welcomeMessage}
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
              onStopGeneration={interruptActiveRequest}
              errorMessage={streamError}
              onRetry={retryContent === null ? undefined : handleRetry}
              retryWarning={
                retryContent === null
                  ? undefined
                  : 'Tentar novamente envia uma nova mensagem. A tentativa anterior pode já ter sido registrada.'
              }
              suggestions={chatData.suggestions}
              onSelectSuggestion={handleSelectSuggestion}
              onRetrySuggestions={chatData.reloadSuggestions}
              history={chatData.history}
              onRetryHistory={chatData.reloadHistory}
              newConversation={newConversationControl}
              feedbackStates={messageFeedback.states}
              onFeedback={messageFeedback.select}
              selectedConversationId={currentConversation?.id}
              onSelectConversation={handleSelectConversation}
              theme={theme}
              onToggleTheme={toggleTheme}
              title={headerTitle}
              description={publicConfig.description}
              welcomeMessage={publicConfig.welcomeMessage}
            />
          )
        ) : null}
      </div>
      {embedMode.enabled ? null : (
        <FloatingChatButton
          ref={launcherRef}
          isOpen={isOpen}
          onClick={toggleChat}
          panelId="chat-panel"
        />
      )}
    </div>
  );
}

export default App;
