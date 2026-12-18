import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import HistoryPanel from './HistoryPanel';
import {
  historicoCarregando,
  historicoErro,
  historicoExemplo,
  historicoVazio,
} from '../fixtures/chatFixtures';

const meta = {
  title: 'Chat/Histórico',
  component: HistoryPanel,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="flex max-h-[80dvh] w-full max-w-72 flex-col bg-sidebar">
        <Story />
      </div>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          'Disclosure do histórico com botão nomeado, estado expandido, seleção de conversa e regiões de status/erro.',
      },
    },
  },
  argTypes: {
    data: {
      control: false,
      description: 'Fixture definida pela story.',
    },
    isOpen: {
      control: 'boolean',
      description: 'Exibe ou recolhe a lista do histórico.',
      table: { defaultValue: { summary: 'true' } },
    },
    onToggle: {
      control: false,
      description: 'Ação registrada na aba Actions.',
    },
    onRetry: {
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
  },
} satisfies Meta<typeof HistoryPanel>;
export default meta;
type Story = StoryObj<typeof meta>;

const baseArgs = {
  data: historicoExemplo,
  isOpen: true,
  onToggle: fn(),
  onRetry: fn(),
  selectedConversationId: undefined,
  onSelectConversation: fn(),
};

export const ComItens: Story = {
  args: baseArgs,
};
export const ConversaSelecionada: Story = {
  args: {
    ...baseArgs,
    selectedConversationId: historicoExemplo.items[0]?.id,
  },
};
export const Vazio: Story = {
  args: {
    ...baseArgs,
    data: historicoVazio,
  },
};
export const Carregando: Story = {
  args: {
    ...baseArgs,
    data: historicoCarregando,
  },
};
export const Erro: Story = {
  args: {
    ...baseArgs,
    data: historicoErro,
  },
};
