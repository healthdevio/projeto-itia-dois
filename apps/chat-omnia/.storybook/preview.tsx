import type { Preview } from '@storybook/react-vite';
import '../src/index.css';
import '../public/embed-widget.css';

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
          name: 'Widget compacto',
          styles: { width: '320px', height: '384px' },
        },
        expandido: {
          name: 'Widget expandido',
          styles: { width: '600px', height: '720px' },
        },
      },
    },
  },
  decorators: [
    (Story, context) => {
      const theme = context.globals.tema === 'escuro' ? 'dark' : 'light';
      document.documentElement.lang = 'pt-BR';
      document.body.classList.toggle('dark', theme === 'dark');
      return (
        <div
          className={`omnia-widget-theme-${theme} min-h-screen bg-background p-4 text-foreground`}
        >
          <Story />
        </div>
      );
    },
  ],
};

export default preview;
