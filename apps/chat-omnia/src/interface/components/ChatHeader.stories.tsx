import type { Meta, StoryObj } from '@storybook/react-vite';
import { useStoryTheme } from '../fixtures/useStoryTheme';
import { fn } from 'storybook/test';
import ChatHeader from './ChatHeader';

const meta = {
  title: 'Chat/Cabeçalho',
  component: ChatHeader,
  tags: ['autodocs'],
  render: function Render(args) {
    const theme = useStoryTheme();
    return (
      <div id={args.panelId}>
        <ChatHeader {...args} {...theme} />
      </div>
    );
  },
  parameters: {
    docs: {
      description: {
        component:
          'Cabeçalho com título e botões nativos para nova conversa, alternar tema, fechar e expandir. Os botões têm nomes acessíveis e foco visível.',
      },
    },
  },
  argTypes: {
    theme: {
      control: false,
      description: 'Segue o tema da barra do Storybook.',
    },
    onToggleTheme: {
      control: false,
      description: 'Alterna o tema de todas as stories.',
    },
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
export const Compacto: Story = {
  args: { ...base, isExpanded: false },
};
export const Expandido: Story = {
  args: { ...base, isExpanded: true },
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
};
