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
  parameters: {
    docs: {
      description: {
        component:
          'Disclosure do histórico com botão nomeado, estado expandido e regiões de status/erro. Os itens são informativos e não selecionáveis.',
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
  },
} satisfies Meta<typeof HistoryPanel>;
export default meta;
type Story = StoryObj<typeof meta>;
export const ComItens: Story = {
  args: {
    data: historicoExemplo,
    isOpen: true,
    onToggle: fn(),
    onRetry: fn(),
  },
};
export const Vazio: Story = {
  args: {
    data: historicoVazio,
    isOpen: true,
    onToggle: fn(),
    onRetry: fn(),
  },
};
export const Carregando: Story = {
  args: {
    data: historicoCarregando,
    isOpen: true,
    onToggle: fn(),
    onRetry: fn(),
  },
};
export const Erro: Story = {
  args: {
    data: historicoErro,
    isOpen: true,
    onToggle: fn(),
    onRetry: fn(),
  },
};
