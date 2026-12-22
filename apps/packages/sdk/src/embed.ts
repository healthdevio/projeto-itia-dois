export interface ScreenContext {
  page?: string;
  module?: string;
  route?: string;
}
export interface ActionDecision {
  status: 'completed' | 'cancelled';
  resource?: string;
}
export interface EmbedEvents {
  diagnostic: { step: string; state: 'ok' | 'error' | 'warning' | 'unchecked' };
  ready: Record<string, never>;
  'context.updated': ScreenContext;
  'action.completed': { resource: string };
  'action.failed': Record<string, never>;
}
export interface OmniaEmbed {
  init(options: {
    agentId?: string;
    systemId: string;
    tokenProvider: (context: ScreenContext) => Promise<string>;
  }): void;
  diagnostics(): Record<string, string>;
  open(): void;
  close(): void;
  toggle(): void;
  destroy(): void;
  setContext(context: ScreenContext): void;
  updateContext(context: ScreenContext): void;
  clearContext(): void;
  on<K extends keyof EmbedEvents>(
    name: K,
    callback: (event: EmbedEvents[K]) => void,
  ): () => void;
  decide(
    id: string,
    confirmed: boolean,
    submit: (id: string, confirmed: boolean) => Promise<ActionDecision>,
  ): Promise<ActionDecision>;
}
declare global {
  interface Window {
    Omnia: OmniaEmbed;
  }
}
