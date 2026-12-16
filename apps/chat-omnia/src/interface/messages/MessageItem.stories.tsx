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
          'Mensagem renderizada como texto React, com prefixo acessível do autor e data semântica opcional exibida para respostas da IA apenas quando há conteúdo.',
      },
    },
  },
  argTypes: {
    author: {
      control: 'inline-radio',
      options: ['user', 'omnia'],
      description: 'Autor da mensagem.',
      table: { defaultValue: { summary: 'user' } },
    },
    content: {
      control: 'text',
      description:
        'Conteúdo renderizado como texto, inclusive caracteres especiais.',
    },
    date: {
      control: 'text',
      description: 'Data opcional em formato ISO.',
    },
    message_id: {
      control: 'text',
      description: 'Identificador da mensagem.',
    },
    feedback: {
      control: false,
      description: 'Estado de avaliação omitido neste exemplo.',
    },
    onFeedback: {
      control: false,
      description: 'Callback opcional de avaliação.',
    },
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
export const TrechoIncompleto: Story = {
  args: {
    message_id: 'msg-incomplete',
    author: 'omnia',
    content:
      'Resposta parcial: primeira linha.\n%s <script>alert("x")</script>',
    incomplete: true,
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
export const OmniaSemConteudoComData: Story = {
  args: {
    message_id: 'msg-ai-empty',
    author: 'omnia',
    content: '',
    date: '2026-12-01T12:00:00.000Z',
  },
};
