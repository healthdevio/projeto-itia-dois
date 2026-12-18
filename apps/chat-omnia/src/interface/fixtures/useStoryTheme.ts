import { useGlobals } from 'storybook/preview-api';
import type { ThemeMode } from '../../hooks/useTheme';

export function useStoryTheme() {
  const [{ tema }, updateGlobals] = useGlobals();
  const theme: ThemeMode = tema === 'escuro' ? 'dark' : 'light';
  return {
    theme,
    onToggleTheme: () =>
      updateGlobals({ tema: theme === 'dark' ? 'claro' : 'escuro' }),
  };
}
