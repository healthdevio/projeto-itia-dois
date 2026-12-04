import type { Meta, StoryObj } from '@storybook/react-vite';
import HistoryItem from './HistoryItem';
import { conversasExemplo } from '../fixtures/chatFixtures';

const meta = {
  title: 'Chat/Histórico/Item',
  component: HistoryItem,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Resumo sem interação de uma conversa anterior, com horários semânticos e conteúdo textual.',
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
