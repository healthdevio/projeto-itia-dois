import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { useRef, type ComponentProps } from 'react';
import MiniChat from './MiniChat';
import { CONVERSATION_STATES } from '../../types/chat-contracts';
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

const meta = {
  title: 'Chat/Painel compacto',
  component: MiniChat,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Painel compacto do chat, renderizado isoladamente com fixtures sintéticas. Dialog não modal; Escape fecha; controles mantêm semântica nativa.',
      },
    },
    layout: 'fullscreen',
  },
  argTypes: {
    state: {
      control: 'select',
      options: [...CONVERSATION_STATES, 'greeting'],
      description: 'Estado real da conversa ou saudação visual.',
      table: { defaultValue: { summary: 'greeting' } },
    },
    isExpanded: { control: false, description: 'Mantém este painel compacto.' },
    onToggleExpanded: {
      control: false,
      description: 'Ação registrada na aba Actions.',
    },
    onClose: { control: false, description: 'Ação registrada na aba Actions.' },
    panelId: { control: false, description: 'ID do painel de demonstração.' },
    inputRef: { control: false, description: 'Referência interna do campo.' },
    messages: {
      control: false,
      description: 'Fixture definida pela story.',
    },
    onSendMessage: {
      control: false,
      description: 'Ação registrada na aba Actions, sem envio real.',
    },
    suggestions: {
      control: false,
      description: 'Fixture definida pela story.',
    },
    onSelectSuggestion: {
      control: false,
      description: 'Ação registrada na aba Actions, sem envio real.',
    },
    onRetrySuggestions: {
      control: false,
      description: 'Recarga sintética registrada na aba Actions.',
    },
    history: {
      control: false,
      description: 'Fixture sintética de histórico.',
    },
    onRetryHistory: {
      control: false,
      description: 'Recarga sintética registrada na aba Actions.',
    },
    selectedConversationId: {
      control: 'text',
      description: 'ID da conversa selecionada no histórico.',
    },
    onSelectConversation: {
      control: false,
      description: 'Ação registrada na aba Actions ao selecionar conversa.',
    },
    newConversation: {
      control: false,
      description: 'Callbacks de demonstração, sem criar conversa.',
    },
    feedbackStates: {
      control: false,
      description: 'Estados sintéticos de feedback das mensagens.',
    },
    onFeedback: {
      control: false,
      description: 'Ação registrada na aba Actions, sem persistir feedback.',
    },
  },
} satisfies Meta<typeof MiniChat>;
export default meta;
type Story = StoryObj<typeof meta>;

function Preview(args: ComponentProps<typeof MiniChat>) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  return (
    <div
      id={args.panelId}
      className="relative h-[384px] w-[320px] overflow-hidden border bg-background"
    >
      <MiniChat {...args} inputRef={inputRef} />
    </div>
  );
}
const baseArgs = {
  isExpanded: false,
  onToggleExpanded: fn(),
  onClose: fn(),
  panelId: 'mini-story-panel',
  inputRef: { current: null },
  messages: [],
  onSendMessage: fn(),
  state: 'greeting',
  errorMessage:
    'Não foi possível concluir a resposta. O trecho recebido está incompleto.',
  onRetry: fn(),
  retryWarning:
    'Tentar novamente envia uma nova mensagem. A tentativa anterior pode já ter sido registrada.',
  suggestions: sugestoesVazias,
  onSelectSuggestion: fn(),
  onRetrySuggestions: fn(),
  history: historicoExemplo,
  onRetryHistory: fn(),
  selectedConversationId: undefined,
  onSelectConversation: fn(),
  newConversation: { onStart: fn(), isStarting: false },
  feedbackStates: feedbackVazio,
  onFeedback: fn(),
} satisfies ComponentProps<typeof MiniChat>;
export const VazioESaudacao: Story = {
  args: baseArgs,
  render: (args) => <Preview {...args} />,
};
export const ConversaCurta: Story = {
  args: {
    ...baseArgs,
    state: 'success',
    messages: mensagensExemplo,
    suggestions: sugestoesExemplo,
  },
  render: (args) => <Preview {...args} />,
};
export const ConversaLongaComRolagem: Story = {
  args: {
    ...baseArgs,
    state: 'success',
    messages: mensagensLongas,
    suggestions: sugestoesExemplo,
  },
  render: (args) => <Preview {...args} />,
};
export const ConversaSelecionadaNoHistorico: Story = {
  args: {
    ...baseArgs,
    state: 'success',
    messages: mensagensExemplo,
    suggestions: sugestoesExemplo,
    selectedConversationId: historicoExemplo.items[0]?.id,
  },
  render: (args) => <Preview {...args} />,
};
export const Carregando: Story = {
  args: {
    ...baseArgs,
    state: 'streaming',
    messages: mensagensExemplo,
    suggestions: sugestoesCarregando,
  },
  render: (args) => <Preview {...args} />,
};
export const Erro: Story = {
  args: {
    ...baseArgs,
    state: 'error',
    messages: mensagensExemplo,
    suggestions: sugestoesErro,
  },
  render: (args) => <Preview {...args} />,
};
