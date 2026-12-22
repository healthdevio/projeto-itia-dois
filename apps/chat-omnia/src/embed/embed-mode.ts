import { parentOrigin } from './credential.ts';
export type EmbedTheme = 'light' | 'dark';

export interface EmbedMode {
  enabled: boolean;
  theme: EmbedTheme | null;
  desktopLayout: boolean;
}

export const EMBED_CLOSE_MESSAGE = { type: 'omnia:close' } as const;
export const EMBED_EXPANDED_MESSAGE = 'omnia:embed-expanded' as const;

export function readEmbedMode(search: string): EmbedMode {
  const params = new URLSearchParams(search);
  const theme = params.get('theme');
  return {
    enabled: params.get('embed') === '1',
    theme: theme === 'light' || theme === 'dark' ? theme : null,
    desktopLayout: params.get('layout') === 'desktop',
  };
}

/** Título explícito do embed; ausente ou inválido mantém o configurado. */
export function readEmbedTitle(search: string): string | null {
  const title = new URLSearchParams(search).get('title')?.trim();
  if (!title || title.length > 80 || /\p{Cc}/u.test(title)) return null;
  return title;
}

interface MessageTarget {
  postMessage(message: unknown, targetOrigin: string): void;
}

export function notifyHostClose(
  target: MessageTarget | null | undefined,
): void {
  if (!target) return;
  target.postMessage(EMBED_CLOSE_MESSAGE, parentOrigin() ?? '*');
}
