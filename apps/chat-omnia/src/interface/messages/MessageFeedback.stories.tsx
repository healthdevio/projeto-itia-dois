import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import MessageFeedback from './MessageFeedback';

const meta = {
  title: 'Chat/Mensagens/Feedback',
  component: MessageFeedback,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Controles de avaliação da resposta com botões nomeados, estado pressionado e anúncios de envio, sucesso ou falha.',
      },
    },
  },
  argTypes: {
    state: {
      control: 'object',
      description: 'Estado visual da avaliação; as stories cobrem cada status.',
      table: { defaultValue: { summary: "{ status: 'idle' }" } },
    },
    onSelect: {
      control: false,
      description: 'Ação registrada na aba Actions, sem persistir avaliação.',
    },
  },
} satisfies Meta<typeof MessageFeedback>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Inicial: Story = {
  args: { state: { status: 'idle' }, onSelect: fn() },
};
export const Selecionado: Story = {
  args: {
    state: { status: 'selected', rating: 'positive' },
    onSelect: fn(),
  },
};
export const Enviando: Story = {
  args: {
    state: { status: 'submitting', rating: 'negative' },
    onSelect: fn(),
  },
};
export const Enviado: Story = {
  args: {
    state: { status: 'submitted', rating: 'positive' },
    onSelect: fn(),
  },
};
export const Falha: Story = {
  args: {
    state: {
      status: 'error',
      rating: 'negative',
      error: 'Não foi possível registrar sua avaliação. Tente novamente.',
    },
    onSelect: fn(),
  },
};
