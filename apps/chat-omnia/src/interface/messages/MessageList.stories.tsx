import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import MessageList from './MessageList';
import {
  feedbackVazio,
  mensagensExemplo,
  mensagensLongas,
} from '../fixtures/chatFixtures';

const meta = {
  title: 'Chat/Mensagens/Lista',
  component: MessageList,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Região de log com mensagens adicionadas anunciadas de forma polida. A rolagem segue novas mensagens e respeita movimento reduzido.',
      },
    },
  },
  argTypes: {
    messages: {
      control: false,
      description: 'Fixture definida em cada story.',
    },
    feedbackStates: {
      control: false,
      description: 'Estados de feedback da fixture.',
    },
    onFeedback: {
      control: false,
      description: 'Ação registrada na aba Actions.',
    },
    quickRepliesKey: {
      control: 'text',
      description: 'Chave para atualizar a composição de sugestões.',
      table: { defaultValue: { summary: 'demo' } },
    },
    className: {
      control: 'text',
      description: 'Classes adicionais para o contêiner da lista.',
      table: { defaultValue: { summary: "''" } },
    },
  },
} satisfies Meta<typeof MessageList>;
export default meta;
type Story = StoryObj<typeof meta>;
const callbacks = {
  feedbackStates: feedbackVazio,
  onFeedback: fn(),
  quickRepliesKey: 'demo',
};
export const Vazia: Story = { args: { ...callbacks, messages: [] } };
export const ConversaCurta: Story = {
  args: { ...callbacks, messages: mensagensExemplo },
};
export const ConversaLonga: Story = {
  args: { ...callbacks, messages: mensagensLongas },
  decorators: [
    (Story) => (
      <div className="h-96">
        <Story />
      </div>
    ),
  ],
};
