import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ComponentProps } from 'react';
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
    isExpanded: { control: 'boolean' },
    onToggleExpanded: { control: false },
    onClose: { control: false },
    panelId: { control: 'text' },
    newConversation: { control: false },
  },
} satisfies Meta<typeof ChatHeader>;
export default meta;
type Story = StoryObj<typeof meta>;
const base = {
  onToggleExpanded: () => {},
  onClose: () => {},
  panelId: 'chat-header-story-panel',
  newConversation: { onStart: () => {}, isStarting: false },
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
