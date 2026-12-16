import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ComponentProps } from 'react';
import { fn } from 'storybook/test';
import ChatHeader from './ChatHeader';

const meta = {
  title: 'Chat/Cabeçalho',
  component: ChatHeader,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Cabeçalho com título e botões nativos para nova conversa, fechar e expandir. Os botões têm nomes acessíveis e foco visível.',
      },
    },
  },
  argTypes: {
    isExpanded: {
      control: 'boolean',
      description: 'Alterna entre o painel compacto e o expandido.',
      table: { defaultValue: { summary: 'false' } },
    },
    onToggleExpanded: {
      control: false,
      description: 'Ação registrada na aba Actions.',
    },
    onClose: { control: false, description: 'Ação registrada na aba Actions.' },
    panelId: {
      control: false,
      description: 'ID do painel associado ao controle de expansão.',
    },
    newConversation: {
      control: false,
      description: 'Callbacks de demonstração; não iniciam uma conversa real.',
    },
  },
} satisfies Meta<typeof ChatHeader>;
export default meta;
type Story = StoryObj<typeof meta>;
const base = {
  onToggleExpanded: fn(),
  onClose: fn(),
  panelId: 'chat-header-story-panel',
  newConversation: { onStart: fn(), isStarting: false },
};
const Preview = (args: ComponentProps<typeof ChatHeader>) => (
  <div id="chat-header-story-panel">
    <ChatHeader {...args} />
  </div>
);
export const Compacto: Story = {
  args: { ...base, isExpanded: false },
  render: (args) => <Preview {...args} />,
};
export const Expandido: Story = {
  args: { ...base, isExpanded: true },
  render: (args) => <Preview {...args} />,
};
export const IniciandoNovaConversa: Story = {
  args: {
    ...base,
    isExpanded: true,
    newConversation: {
      ...base.newConversation,
      isStarting: true,
    },
  },
  render: (args) => <Preview {...args} />,
};
export const ComErro: Story = {
  args: {
    ...base,
    isExpanded: false,
    newConversation: {
      ...base.newConversation,
      error: 'Não foi possível iniciar uma nova conversa.',
    },
  },
  render: (args) => <Preview {...args} />,
};
