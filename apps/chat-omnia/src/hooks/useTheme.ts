import { useCallback, useEffect, useState } from 'react';

import { readEmbedMode } from '../embed/embed-mode';

export type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'chat-omnia-theme';

function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const isDark = theme === 'dark';
  document.documentElement.classList.toggle('dark', isDark);
  document.documentElement.dataset.theme = theme;
}

function readEmbedTheme(): ThemeMode | null {
  if (typeof window === 'undefined') return null;
  return readEmbedMode(window.location.search).theme;
}

function readInitialTheme(embedTheme: ThemeMode | null): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  if (embedTheme) {
    applyThemeToDocument(embedTheme);
    return embedTheme;
  }
  let resolved: ThemeMode = 'light';
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') {
      resolved = stored;
    } else if (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    ) {
      resolved = 'dark';
    }
  } catch {
    resolved = 'light';
  }
  applyThemeToDocument(resolved);
  return resolved;
}

export function useTheme() {
  const embedTheme = readEmbedTheme();
  const [theme, setThemeState] = useState<ThemeMode>(() =>
    readInitialTheme(embedTheme),
  );

  useEffect(() => {
    applyThemeToDocument(theme);
    if (embedTheme) return;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignora falha de escrita no localStorage
    }
  }, [theme, embedTheme]);

  const setTheme = useCallback((nextTheme: ThemeMode) => {
    setThemeState(nextTheme);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  return {
    theme,
    isDark: theme === 'dark',
    setTheme,
    toggleTheme,
  };
}
