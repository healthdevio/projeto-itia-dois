import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import SuggestionList from './SuggestionList';
import {
  sugestoesCarregando,
  sugestoesErro,
  sugestoesExemplo,
  sugestoesVazias,
} from '../fixtures/chatFixtures';

const meta = {
  title: 'Chat/Sugestões',
  component: SuggestionList,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Sugestões em botões nativos; Enter e Espaço ativam cada opção. O texto é tratado como texto, nunca como HTML.',
      },
    },
  },
  argTypes: {
    data: {
      control: false,
      description: 'Fixture de itens, carregamento, vazio ou erro.',
    },
    onSelect: {
      control: false,
      description: 'Ação registrada na aba Actions, sem envio real.',
    },
  },
} satisfies Meta<typeof SuggestionList>;
export default meta;
type Story = StoryObj<typeof meta>;
export const ComItens: Story = {
  args: { data: sugestoesExemplo, onSelect: fn(), onRetry: fn() },
};
export const Carregando: Story = {
  args: { data: sugestoesCarregando, onSelect: fn(), onRetry: fn() },
};
export const Vazia: Story = {
  args: { data: sugestoesVazias, onSelect: fn(), onRetry: fn() },
};
export const Erro: Story = {
  args: { data: sugestoesErro, onSelect: fn(), onRetry: fn() },
};
