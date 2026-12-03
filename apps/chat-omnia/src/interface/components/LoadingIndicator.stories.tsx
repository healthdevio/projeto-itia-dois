import type { Meta, StoryObj } from '@storybook/react-vite';
import LoadingIndicator from './LoadingIndicator';

const meta = {
  title: 'Chat/Indicador de carregamento',
  component: LoadingIndicator,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'Indicador animado decorativo; o texto acessível de carregamento é fornecido pelo componente pai.',
      },
    },
  },
  argTypes: {},
} satisfies Meta<typeof LoadingIndicator>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Padrao: Story = {};
export const MovimentoReduzido: Story = {
  parameters: {
    docs: {
      description: {
        story:
          'Use a preferência de movimento reduzido do sistema para conferir a animação desativada.',
      },
    },
  },
  decorators: [
    (Story) => (
      <div className="motion-reduce:[&_*]:animate-none">
        <Story />
      </div>
    ),
  ],
};
