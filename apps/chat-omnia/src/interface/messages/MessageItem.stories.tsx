import type { Meta, StoryObj } from '@storybook/react-vite';
import MessageItem from './MessageItem';

const meta = {
  title: 'Chat/Mensagens/Item',
  component: MessageItem,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Mensagem renderizada como texto React, com prefixo acessível do autor e data semântica opcional.',
      },
    },
  },
  argTypes: {
    author: { control: 'inline-radio', options: ['user', 'omnia'] },
    content: { control: 'text' },
    date: { control: 'text' },
    message_id: { control: 'text' },
    feedback: { control: false },
    onFeedback: { control: false },
  },
} satisfies Meta<typeof MessageItem>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Usuario: Story = {
  args: { message_id: 'msg-user', author: 'user', content: 'Olá, Omnia!' },
};
export const Omnia: Story = {
  args: {
    message_id: 'msg-ai',
    author: 'omnia',
    content: 'Olá! Como posso ajudar?',
  },
};
export const TextoLongo: Story = {
  args: {
    message_id: 'msg-long',
    author: 'omnia',
    content:
      'Uma resposta extensa para conferir a quebra de linha e o limite de largura. '.repeat(
        12,
      ),
  },
};
export const CaracteresEQuebras: Story = {
  args: {
    message_id: 'msg-special',
    author: 'user',
    content:
      '<script>alert("x")</script> & "aspas"\nLinha seguinte — ação segura.',
  },
};
export const ComData: Story = {
  args: {
    message_id: 'msg-date',
    author: 'omnia',
    content: 'Resposta com data.',
    date: '2026-12-01T12:00:00.000Z',
  },
};
