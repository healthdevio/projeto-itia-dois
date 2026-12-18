import { fn } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/react-vite';
import HistoryItem from './HistoryItem';
import { conversasExemplo } from '../fixtures/chatFixtures';

const meta = {
  title: 'Chat/Histórico/Item',
  component: HistoryItem,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <ul className="w-full max-w-72 bg-sidebar p-3">
        <Story />
      </ul>
    ),
  ],
  parameters: {
    docs: {
      description: {
        component:
          'Resumo de uma conversa com datas, total de mensagens e prévia da última mensagem. A seleção destaca a conversa atual.',
      },
    },
  },
  argTypes: {
    conversation: {
      control: false,
      description: 'Fixture de conversa sintética definida pela story.',
    },
  },
} satisfies Meta<typeof HistoryItem>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Conversa: Story = { args: { conversation: conversasExemplo[0]! } };
export const SemMensagens: Story = {
  args: { conversation: { ...conversasExemplo[0]!, messages: [] } },
};

export const Selecionada: Story = {
  args: {
    conversation: conversasExemplo[0]!,
    isSelected: true,
    onSelect: fn(),
  },
};
