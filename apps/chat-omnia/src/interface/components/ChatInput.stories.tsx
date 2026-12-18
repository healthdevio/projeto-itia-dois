import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import ChatInput from './ChatInput';

const meta = {
  title: 'Chat/Campo de mensagem',
  component: ChatInput,
  tags: ['autodocs'],
  args: {
    onSendMessage: fn(),
    onStopGeneration: fn(),
    isSending: false,
    initialValue: '',
  },
  render: (args) => <ChatInput key={args.initialValue} {...args} />,
  parameters: {
    docs: {
      description: {
        component:
          'Campo multilinha com label acessível e instrução de teclado. Enter envia; Shift+Enter insere nova linha.',
      },
    },
  },
  argTypes: {
    onSendMessage: {
      control: false,
      description: 'Ação registrada na aba Actions, sem envio real.',
    },
    isSending: {
      control: 'boolean',
      description:
        'Exibe o botão de parar a geração e mantém o texto somente para leitura.',
      table: { defaultValue: { summary: 'false' } },
    },
    initialValue: {
      control: 'text',
      description: 'Texto inicial editável no painel Controls.',
      table: { defaultValue: { summary: "''" } },
    },
  },
} satisfies Meta<typeof ChatInput>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Vazio: Story = { args: { initialValue: '' } };
export const ComTexto: Story = {
  args: { initialValue: 'Olá, gostaria de ajuda.' },
};
export const TextoLongo: Story = {
  args: {
    initialValue: 'Uma mensagem longa de exemplo. '.repeat(30),
  },
};
export const DesabilitadoDuranteEnvio: Story = {
  args: { isSending: true },
};
export const ErroDeValidacao: Story = {
  args: { initialValue: '' },
  render: (args) => (
    <div>
      <p id="erro-demo" role="alert" className="mb-2 text-sm text-destructive">
        Digite uma mensagem antes de enviar.
      </p>
      <ChatInput key={args.initialValue} {...args} />
    </div>
  ),
  parameters: {
    docs: {
      description: {
        story:
          'O componente não recebe prop de erro; esta composição ilustra o texto de validação externo sem mudar seu contrato.',
      },
    },
  },
};
