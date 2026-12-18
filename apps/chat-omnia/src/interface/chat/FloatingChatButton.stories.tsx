import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { useEffect, useRef } from 'react';
import FloatingChatButton from './FloatingChatButton';

const meta = {
  title: 'Chat/Botão flutuante',
  component: FloatingChatButton,
  tags: ['autodocs'],
  parameters: {
    docs: {
      story: { inline: false, height: '140px' },
      description: {
        component:
          'Botão que abre ou fecha o painel do Chat Omnia. Botão nativo com nome, estado expandido e relação com o painel.',
      },
    },
  },
  argTypes: {
    isOpen: {
      control: 'boolean',
      description: 'Indica se o painel está aberto.',
      table: { defaultValue: { summary: 'false' } },
    },
    onClick: {
      control: false,
      description: 'Ação registrada na aba Actions, sem abrir o app.',
    },
    panelId: {
      control: false,
      description: 'ID do elemento associado ao botão.',
    },
  },
} satisfies Meta<typeof FloatingChatButton>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Fechado: Story = {
  args: { isOpen: false, panelId: 'chat-story', onClick: fn() },
  render: (args) => (
    <div id="chat-story">
      <FloatingChatButton {...args} />
    </div>
  ),
};
export const Aberto: Story = {
  args: { isOpen: true, panelId: 'chat-story', onClick: fn() },
  render: (args) => (
    <div id="chat-story">
      <FloatingChatButton {...args} />
    </div>
  ),
  globals: { viewport: { value: 'desktop', isRotated: false } },
};
export const FocoVisivel: Story = {
  args: { isOpen: false, panelId: 'chat-story', onClick: fn() },
  render: () => <FocusButton />,
  parameters: {
    docs: {
      description: {
        story:
          'O botão recebe foco ao abrir a story para inspecionar o indicador de foco.',
      },
    },
  },
};

function FocusButton() {
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => buttonRef.current?.focus(), []);
  return (
    <div>
      <div id="chat-story" />
      <FloatingChatButton
        ref={buttonRef}
        isOpen={false}
        panelId="chat-story"
        onClick={fn()}
      />
    </div>
  );
}
