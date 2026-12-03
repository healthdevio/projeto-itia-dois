import type { Meta, StoryObj } from '@storybook/react-vite';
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
    data: { control: false },
    isOpen: { control: 'boolean' },
    onToggle: { control: false },
  },
} satisfies Meta<typeof HistoryPanel>;
export default meta;
type Story = StoryObj<typeof meta>;
export const ComItens: Story = {
  args: { data: historicoExemplo, isOpen: true, onToggle: () => {} },
};
export const Vazio: Story = {
  args: { data: historicoVazio, isOpen: true, onToggle: () => {} },
};
export const Carregando: Story = {
  args: { data: historicoCarregando, isOpen: true, onToggle: () => {} },
};
export const Erro: Story = {
  args: { data: historicoErro, isOpen: true, onToggle: () => {} },
};
