import type { ChatDataSource } from './ChatDataSource';
import { mockChatDataSource } from './mockChatDataSource';
import { createRestChatDataSource } from './rest/restChatDataSource';

export interface CreateChatDataSourceOptions {
  baseUrl?: string;
  getToken?: () => string | null | Promise<string | null>;
}

export function createChatDataSource(
  options: CreateChatDataSourceOptions = {},
): ChatDataSource {
  const env = import.meta.env as Record<string, string | undefined>;
  const baseUrl = (options.baseUrl ?? env.VITE_API_BASE_URL ?? '').trim();

  if (!baseUrl) {
    return mockChatDataSource;
  }
  const getToken =
    options.getToken ?? (() => (env.VITE_AUTH_TOKEN ?? '').trim() || null);
  return createRestChatDataSource({
    baseUrl,
    getToken,
  });
}
