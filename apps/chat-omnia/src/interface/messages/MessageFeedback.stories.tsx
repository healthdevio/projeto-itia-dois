import type { Meta, StoryObj } from '@storybook/react-vite';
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
    state: { control: 'object', description: 'Estado visual da avaliação.' },
    onSelect: { control: false },
  },
} satisfies Meta<typeof MessageFeedback>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Inicial: Story = {
  args: { state: { status: 'idle' }, onSelect: () => {} },
};
export const Selecionado: Story = {
  args: {
    state: { status: 'selected', rating: 'positive' },
    onSelect: () => {},
  },
};
export const Enviando: Story = {
  args: {
    state: { status: 'submitting', rating: 'negative' },
    onSelect: () => {},
  },
};
export const Enviado: Story = {
  args: {
    state: { status: 'submitted', rating: 'positive' },
    onSelect: () => {},
  },
};
export const Falha: Story = {
  args: {
    state: {
      status: 'error',
      rating: 'negative',
      error: 'Não foi possível registrar sua avaliação. Tente novamente.',
    },
    onSelect: () => {},
  },
};
