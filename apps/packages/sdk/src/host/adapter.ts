import type { HostAdapter } from './contracts.js';

/** Type-checks a host implementation without coupling it to the REST client. */
export function defineHostAdapter<T extends HostAdapter>(adapter: T): T {
  if (!adapter || typeof adapter !== 'object') {
    throw new TypeError('O adaptador Host deve ser um objeto.');
  }
  if (typeof adapter.loadConversationContext !== 'function') {
    throw new TypeError('loadConversationContext deve ser uma função.');
  }
  if (typeof adapter.executeTool !== 'function') {
    throw new TypeError('executeTool deve ser uma função.');
  }
  return adapter;
}
