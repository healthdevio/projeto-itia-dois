import type { Preview } from '@storybook/react-vite';
import '../src/index.css';

const preview: Preview = {
  globalTypes: {
    tema: {
      description: 'Tema de cores do widget',
      toolbar: {
        title: 'Tema',
        icon: 'circlehollow',
        items: [
          { value: 'claro', title: 'Claro' },
          { value: 'escuro', title: 'Escuro' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { tema: 'claro' },
  parameters: {
    layout: 'fullscreen',
    backgrounds: { disable: true },
    controls: { expanded: true },
    viewport: {
      options: {
        pequeno: {
          name: '320 px',
          styles: { width: '320px', height: '720px' },
        },
        mobile: {
          name: 'Celular',
          styles: { width: '390px', height: '844px' },
        },
        tablet: {
          name: 'Tablet',
          styles: { width: '768px', height: '1024px' },
        },
        desktop: {
          name: 'Desktop',
          styles: { width: '1280px', height: '900px' },
        },
        compacto: {
          name: 'Painel compacto no desktop',
          styles: { width: '800px', height: '680px' },
        },
        expandido: {
          name: 'Painel expandido no desktop',
          styles: { width: '1024px', height: '768px' },
        },
      },
    },
  },
  decorators: [
    (Story, context) => {
      const dark = context.globals.tema === 'escuro';
      const root = document.documentElement;
      root.lang = 'pt-BR';
      root.classList.toggle('dark', dark);
      root.dataset.theme = dark ? 'dark' : 'light';
      root.style.colorScheme = root.dataset.theme;
      const panel = context.parameters.chatPanel;
      return (
        <div
          className={
            panel
              ? 'bg-background text-foreground'
              : 'bg-background text-foreground p-4'
          }
        >
          <Story />
        </div>
      );
    },
  ],
};

export default preview;
