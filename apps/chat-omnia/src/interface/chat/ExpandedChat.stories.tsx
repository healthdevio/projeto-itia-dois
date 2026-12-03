import type { Meta, StoryObj } from '@storybook/react-vite';
import { useRef } from 'react';
import ExpandedChat from './ExpandedChat';
import {
  feedbackVazio,
  historicoExemplo,
  mensagensExemplo,
  mensagensLongas,
  sugestoesCarregando,
  sugestoesErro,
  sugestoesExemplo,
  sugestoesVazias,
} from '../fixtures/chatFixtures';
import type { ChatViewState } from '../../types/chat-contracts';

const meta = {
  title: 'Chat/Painel expandido',
  component: ExpandedChat,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Painel expandido do chat, apresentado sem rede ou fluxo da aplicação. Dialog não modal; Escape fecha; log, status e controles nativos.',
      },
    },
    layout: 'fullscreen',
  },
  argTypes: {
    state: {
      control: 'select',
      options: ['greeting', 'idle', 'streaming', 'success', 'error'],
    },
    messages: { control: false },
    suggestions: { control: false },
    history: { control: false },
  },
} satisfies Meta<typeof ExpandedChat>;
export default meta;
type Story = StoryObj<typeof meta>;

function Preview({
  state = 'greeting',
  messages = [],
  suggestions = sugestoesVazias,
}: {
  state?: ChatViewState;
  messages?: typeof mensagensExemplo;
  suggestions?: typeof sugestoesExemplo;
}) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  return (
    <div
      id="expanded-story-panel"
      className="relative h-[720px] w-[600px] overflow-hidden border bg-background"
    >
      <ExpandedChat
        isExpanded
        onToggleExpanded={() => {}}
        onClose={() => {}}
        panelId="expanded-story-panel"
        inputRef={inputRef}
        messages={messages}
        onSendMessage={() => {}}
        state={state}
        suggestions={suggestions}
        onSelectSuggestion={() => {}}
        history={historicoExemplo}
        newConversation={{ onStart: () => {}, isStarting: false }}
        feedbackStates={feedbackVazio}
        onFeedback={() => {}}
      />
    </div>
  );
}
const baseArgs = {
  isExpanded: true,
  onToggleExpanded: () => {},
  onClose: () => {},
  panelId: 'expanded-story-panel',
  inputRef: { current: null },
  messages: [],
  onSendMessage: () => {},
  state: 'greeting' as ChatViewState,
  suggestions: sugestoesVazias,
  onSelectSuggestion: () => {},
  history: historicoExemplo,
  newConversation: { onStart: () => {}, isStarting: false },
  feedbackStates: feedbackVazio,
  onFeedback: () => {},
};
export const VazioESaudacao: Story = {
  args: baseArgs,
  render: ({ state, messages, suggestions }) => (
    <Preview state={state} messages={messages} suggestions={suggestions} />
  ),
};
export const ConversaCurta: Story = {
  args: {
    ...baseArgs,
    state: 'success',
    messages: mensagensExemplo,
    suggestions: sugestoesExemplo,
  },
  render: ({ state, messages, suggestions }) => (
    <Preview state={state} messages={messages} suggestions={suggestions} />
  ),
};
export const ConversaLongaComRolagem: Story = {
  args: {
    ...baseArgs,
    state: 'success',
    messages: mensagensLongas,
    suggestions: sugestoesExemplo,
  },
  render: ({ state, messages, suggestions }) => (
    <Preview state={state} messages={messages} suggestions={suggestions} />
  ),
};
export const Carregando: Story = {
  args: {
    ...baseArgs,
    state: 'streaming',
    messages: mensagensExemplo,
    suggestions: sugestoesCarregando,
  },
  render: ({ state, messages, suggestions }) => (
    <Preview state={state} messages={messages} suggestions={suggestions} />
  ),
};
export const Erro: Story = {
  args: {
    ...baseArgs,
    state: 'error',
    messages: mensagensExemplo,
    suggestions: sugestoesErro,
  },
  render: ({ state, messages, suggestions }) => (
    <Preview state={state} messages={messages} suggestions={suggestions} />
  ),
};
