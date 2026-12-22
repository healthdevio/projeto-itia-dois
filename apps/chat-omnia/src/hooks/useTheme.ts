import { useCallback, useEffect, useState } from 'react';

import { readEmbedMode } from '../embed/embed-mode';
import type { AgentConfigTheme } from '../../../packages/sdk/src/agent-config';
import {
  configuredThemeMode,
  shouldPersistLocalTheme,
  type ThemeMode,
} from '../theme-preference';

export type { ThemeMode };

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

export function useTheme(configuredTheme?: AgentConfigTheme) {
  const embedTheme = readEmbedTheme();
  const configTheme = configuredThemeMode(configuredTheme);
  const [localTheme] = useState<ThemeMode>(() =>
    readInitialTheme(embedTheme ?? configTheme),
  );
  const themeKey = embedTheme ?? configTheme ?? 'local';
  const [override, setOverride] = useState<{
    key: string;
    theme: ThemeMode;
  } | null>(null);
  const theme =
    override?.key === themeKey
      ? override.theme
      : (embedTheme ?? configTheme ?? localTheme);

  useEffect(() => {
    applyThemeToDocument(theme);
    // Tema explícito do embed ou persistido para o agente não deve contaminar a
    // preferência local usada por experiências sem configuração.
    if (!shouldPersistLocalTheme(embedTheme, configuredTheme)) return;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignora falha de escrita no localStorage
    }
  }, [theme, embedTheme, configuredTheme]);

  const setTheme = useCallback(
    (nextTheme: ThemeMode) => {
      setOverride({ key: themeKey, theme: nextTheme });
    },
    [themeKey],
  );

  const toggleTheme = useCallback(() => {
    setOverride((previous) => ({
      key: themeKey,
      theme:
        (previous?.key === themeKey ? previous.theme : theme) === 'dark'
          ? 'light'
          : 'dark',
    }));
  }, [themeKey, theme]);

  return {
    theme,
    isDark: theme === 'dark',
    setTheme,
    toggleTheme,
  };
}
