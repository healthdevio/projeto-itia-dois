import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useRef, useState } from 'react';
import FloatingChatButton from './FloatingChatButton';

const meta = {
  title: 'Chat/Botão flutuante',
  component: FloatingChatButton,
  tags: ['autodocs'],
  parameters: {
    docs: {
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
    },
    onClick: { control: false },
    panelId: { control: 'text' },
  },
} satisfies Meta<typeof FloatingChatButton>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Fechado: Story = {
  args: { isOpen: false, panelId: 'chat-story', onClick: () => {} },
  render: (args) => (
    <div id="chat-story">
      <FloatingChatButton {...args} />
    </div>
  ),
};
export const Aberto: Story = {
  args: { isOpen: true, panelId: 'chat-story', onClick: () => {} },
  render: (args) => (
    <div id="chat-story">
      <FloatingChatButton {...args} />
    </div>
  ),
  parameters: { viewport: { defaultViewport: 'desktop' } },
};
export const FocoVisivel: Story = {
  args: { isOpen: false, panelId: 'chat-story', onClick: () => {} },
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
  const [isOpen, setIsOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => buttonRef.current?.focus(), []);
  return (
    <div>
      <div id="chat-story" hidden={!isOpen} />
      <FloatingChatButton
        ref={buttonRef}
        isOpen={isOpen}
        panelId="chat-story"
        onClick={() => setIsOpen(!isOpen)}
      />
    </div>
  );
}
