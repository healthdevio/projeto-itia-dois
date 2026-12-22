import type { AgentConfigTheme } from '../../packages/sdk/src/agent-config.ts';

export type ThemeMode = 'light' | 'dark';

/** Tema persistido só participa quando é explícito; `auto` mantém o padrão. */
export function configuredThemeMode(
  configuredTheme?: AgentConfigTheme,
): ThemeMode | null {
  return configuredTheme === 'light' || configuredTheme === 'dark'
    ? configuredTheme
    : null;
}

/**
 * Precedência do tema: opção explícita do embed > configuração persistida >
 * preferência local/navegador (representada por `null`).
 */
export function selectThemeOverride(
  embedTheme: ThemeMode | null,
  configuredTheme?: AgentConfigTheme,
): ThemeMode | null {
  return embedTheme ?? configuredThemeMode(configuredTheme);
}

/** Tema controlado por embed/config não deve contaminar a preferência local. */
export function shouldPersistLocalTheme(
  embedTheme: ThemeMode | null,
  configuredTheme?: AgentConfigTheme,
): boolean {
  return embedTheme === null && configuredThemeMode(configuredTheme) === null;
}
