import type { ChatDataSource } from './ChatDataSource';
import { mockChatDataSource } from './mockChatDataSource';
import { createRestChatDataSource } from './rest/restChatDataSource';

export interface CreateChatDataSourceOptions {
  baseUrl?: string;
}

export function createChatDataSource(
  options: CreateChatDataSourceOptions = {},
): ChatDataSource {
  if (
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).has('agentId')
  )
    return createRestChatDataSource({ baseUrl: '/' });
  const env = import.meta.env;
  const baseUrl = (options.baseUrl ?? env.VITE_API_BASE_URL ?? '').trim();

  if (env.VITE_CHAT_DATA_SOURCE === 'mock') {
    return mockChatDataSource;
  }

  if (!baseUrl) {
    return env.DEV
      ? createRestChatDataSource({ baseUrl: '/' })
      : mockChatDataSource;
  }
  return createRestChatDataSource({ baseUrl });
}
