import type { Meta, StoryObj } from '@storybook/react-vite';
import ChatInput from './ChatInput';

const meta = {
  title: 'Chat/Campo de mensagem',
  component: ChatInput,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Campo multilinha com label acessível e instrução de teclado. Enter envia; Shift+Enter insere nova linha.',
      },
    },
  },
  argTypes: {
    onSendMessage: { control: false },
    isSending: { control: 'boolean' },
  },
} satisfies Meta<typeof ChatInput>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Vazio: Story = { args: { onSendMessage: () => {} } };
export const ComTexto: Story = {
  args: { onSendMessage: () => {}, initialValue: 'Olá, gostaria de ajuda.' },
};
export const TextoLongo: Story = {
  args: {
    onSendMessage: () => {},
    initialValue: 'Uma mensagem longa de exemplo. '.repeat(30),
  },
};
export const DesabilitadoDuranteEnvio: Story = {
  args: { onSendMessage: () => {}, isSending: true },
};
export const ErroDeValidacao: Story = {
  args: { onSendMessage: () => {} },
  render: () => (
    <div>
      <p id="erro-demo" role="alert" className="mb-2 text-sm text-destructive">
        Digite uma mensagem antes de enviar.
      </p>
      <ChatInput onSendMessage={() => {}} />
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
