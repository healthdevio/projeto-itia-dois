import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import {
  CONVERSATION_STATES,
  type ChatViewState,
} from '../../types/chat-contracts';
import ChatStateView from './ChatStateView';

const meta = {
  title: 'Chat/Estados',
  component: ChatStateView,
  tags: ['autodocs'],
  args: { state: 'greeting', mensagensCount: 0 },
  parameters: {
    docs: {
      description: {
        component:
          'Apresenta a saudação, o indicador de resposta e o erro. idle e success existem no contrato, mas não geram conteúdo visual.',
      },
    },
  },
  argTypes: {
    state: {
      control: 'select',
      options: [...CONVERSATION_STATES, 'greeting'],
      description: 'Estado real da conversa ou saudação visual.',
      table: { defaultValue: { summary: 'greeting' } },
    },
    mensagensCount: {
      control: { type: 'number', min: 0 },
      description: 'Quantidade de mensagens já exibidas.',
      table: { defaultValue: { summary: '0' } },
    },
  },
} satisfies Meta<typeof ChatStateView>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Saudacao: Story = {
  args: { state: 'greeting', mensagensCount: 0 },
};
export const Idle: Story = {
  args: { state: 'idle', mensagensCount: 0 },
  parameters: {
    docs: { description: { story: 'Sem saída visual no componente.' } },
  },
};
export const Streaming: Story = {
  args: { state: 'streaming', mensagensCount: 2 },
};
export const Success: Story = {
  args: { state: 'success', mensagensCount: 2 },
  parameters: {
    docs: {
      description: {
        story:
          'Sem saída visual; a resposta final aparece na lista de mensagens.',
      },
    },
  },
};
export const Error: Story = { args: { state: 'error', mensagensCount: 2 } };
export const ErrorComTentativa: Story = {
  args: {
    state: 'error',
    mensagensCount: 2,
    errorMessage:
      'Não foi possível concluir a resposta. O trecho recebido está incompleto.',
    retryWarning:
      'Tentar novamente envia uma nova mensagem. A tentativa anterior pode já ter sido registrada.',
    onRetry: fn(),
  },
};
export const Comparacao: Story = {
  args: { state: 'greeting', mensagensCount: 0 },
  render: () => (
    <div className="grid gap-2">
      {([...CONVERSATION_STATES, 'greeting'] as ChatViewState[]).map(
        (state) => (
          <section key={state} className="rounded border p-2">
            <h2 className="text-xs font-semibold">{state}</h2>
            <ChatStateView
              state={state}
              mensagensCount={state === 'greeting' ? 0 : 2}
            />
          </section>
        ),
      )}
    </div>
  ),
};
