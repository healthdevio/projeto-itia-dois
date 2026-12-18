import type { Meta, StoryObj } from '@storybook/react-vite';
import StatusBadge from './StatusBadge';

const meta = {
  title: 'Chat/Status do assistente',
  component: StatusBadge,
  tags: ['autodocs'],
  argTypes: {
    label: { control: 'text', description: 'Texto do indicador na saudação.' },
  },
} satisfies Meta<typeof StatusBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Ativo: Story = {};
export const Personalizado: Story = {
  args: { label: 'Assistente disponível' },
};
