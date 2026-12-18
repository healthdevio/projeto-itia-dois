import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import type { ComponentProps } from 'react';
import { PanelPreview } from './PanelPreview';
import { useStoryTheme } from '../fixtures/useStoryTheme';
import ExpandedChat from './ExpandedChat';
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
  title: 'Chat/Painel expandido',
  component: ExpandedChat,
  tags: ['autodocs'],
  render: function Render(args) {
    const theme = useStoryTheme();
    return <PanelPreview {...args} {...theme} />;
  },
  parameters: {
    chatPanel: true,
    docs: {
      story: { inline: false, height: '680px' },
      description: {
        component:
          'Painel expandido do chat, apresentado sem rede ou fluxo da aplicação. Dialog não modal; Escape fecha; log, status e controles nativos.',
      },
    },
  },
  argTypes: {
    theme: {
      control: false,
      description: 'Segue o tema da barra do Storybook.',
    },
    onToggleTheme: {
      control: false,
      description: 'Alterna o tema de todas as stories.',
    },
    state: {
      control: 'select',
      options: [...CONVERSATION_STATES, 'greeting', 'cancelled'],
      description: 'Estado real da conversa ou saudação visual.',
      table: { defaultValue: { summary: 'greeting' } },
    },
    isExpanded: {
      control: false,
      description: 'Abre em tela cheia.',
    },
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
} satisfies Meta<typeof ExpandedChat>;
export default meta;
type Story = StoryObj<typeof meta>;

const baseArgs = {
  isExpanded: true,
  onToggleExpanded: fn(),
  onClose: fn(),
  panelId: 'expanded-story-panel',
  inputRef: { current: null },
  messages: [],
  onSendMessage: fn(),
  onStopGeneration: fn(),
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
} satisfies ComponentProps<typeof ExpandedChat>;
export const VazioESaudacao: Story = {
  args: baseArgs,
};
export const ConversaCurta: Story = {
  args: {
    ...baseArgs,
    state: 'success',
    messages: mensagensExemplo,
    suggestions: sugestoesExemplo,
  },
};
export const ConversaLongaComRolagem: Story = {
  args: {
    ...baseArgs,
    state: 'success',
    messages: mensagensLongas,
    suggestions: sugestoesExemplo,
  },
};
export const ConversaSelecionadaNoHistorico: Story = {
  args: {
    ...baseArgs,
    state: 'success',
    messages: mensagensExemplo,
    suggestions: sugestoesExemplo,
    selectedConversationId: historicoExemplo.items[0]?.id,
  },
};
export const Carregando: Story = {
  args: {
    ...baseArgs,
    state: 'streaming',
    messages: mensagensExemplo,
    suggestions: sugestoesCarregando,
  },
};
export const GeracaoInterrompida: Story = {
  args: { ...baseArgs, state: 'cancelled', messages: mensagensExemplo },
};
export const Erro: Story = {
  args: {
    ...baseArgs,
    state: 'error',
    messages: mensagensExemplo,
    suggestions: sugestoesErro,
  },
};
