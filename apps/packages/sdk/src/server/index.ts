export { openApiRead, mcpRead } from './imports.js';
import { timingSafeEqual } from 'node:crypto';
import {
  HostIntegrationError,
  type HostTool,
  type HostPrincipal,
  type HostToolCall,
  type HostToolOutput,
  type HostPermissionCode,
} from '../host/index.js';
export { issueEmbedToken, type EmbedClaims } from './token.js';
export { postgresActions, type Transaction } from './postgres.js';

export type Action = {
  principal: HostPrincipal;
  call: HostToolCall;
  summary: string;
  resource: string;
};
export type ActionStore<T> = {
  propose(action: Action): Promise<HostToolOutput>;
  decide(
    principal: HostPrincipal,
    id: string,
    confirm: boolean,
    run: (action: Action, tx: T) => Promise<HostToolOutput>,
  ): Promise<HostToolOutput>;
};
type Tool<T> = HostTool & {
  validInput: (data: unknown) => boolean;
  validOutput: (data: unknown) => boolean;
} & (
    | {
        kind: 'read';
        execute: (
          p: HostPrincipal,
          input: HostToolCall['arguments'],
        ) => Promise<HostToolOutput>;
      }
    | {
        kind: 'write';
        resource: string;
        preview: (
          p: HostPrincipal,
          input: HostToolCall['arguments'],
        ) => Promise<string>;
        execute: (
          p: HostPrincipal,
          input: HostToolCall['arguments'],
          tx: T,
        ) => Promise<HostToolOutput>;
      }
  );
function reject(
  code: 'forbidden' | 'invalid_arguments' | 'unauthorized' = 'forbidden',
): never {
  throw new HostIntegrationError(code, 'Host rejected request');
}
export function createOmniaHost<T>(config: {
  integration: string;
  system: string;
  tenant: string;
  apiKey: string;
  actions: ActionStore<T>;
  resolve: (principal: HostPrincipal) => Promise<{
    permissions: HostPermissionCode[];
    page?: string;
    documentation?: string;
  } | null>;
}) {
  if (config.apiKey.trim().length < 32) throw new Error('Invalid key');
  const tools = new Map<string, Tool<T>>();
  async function resolve(p: HostPrincipal) {
    if (
      !p ||
      p.host_id !== config.system ||
      p.tenant_id !== config.tenant ||
      p.integration_id !== config.integration ||
      !p.user_id ||
      !p.session_id
    )
      return reject();
    const user = await config.resolve(p);
    if (!user) return reject();
    const allowed = [...tools.values()].filter((t) =>
      t.required_permissions.every((g) => user.permissions.includes(g)),
    );
    return { user, allowed };
  }
  async function dispatch(p: HostPrincipal, call: HostToolCall, tx?: T) {
    const { allowed } = await resolve(p);
    const tool = allowed.find((t) => t.name === call?.tool_name);
    if (!tool) return reject();
    if (
      typeof call.id !== 'string' ||
      !call.id ||
      call.id.length > 180 ||
      !call.context?.conversation_id ||
      !tool.validInput(call.arguments)
    )
      return reject('invalid_arguments');
    if (tool.kind === 'write' && tx === undefined) {
      const summary = await tool.preview(p, call.arguments);
      return config.actions.propose({
        principal: p,
        call,
        summary,
        resource: tool.resource,
      });
    }
    if (tx !== undefined && tool.kind !== 'write') return reject();
    const result =
      tool.kind === 'read'
        ? await tool.execute(p, call.arguments)
        : await tool.execute(p, call.arguments, tx!);
    if (!tool.validOutput(result)) return reject('invalid_arguments');
    return result;
  }
  return {
    registerTool(tool: Tool<T>) {
      if (
        tools.has(tool.name) ||
        !tool.required_permissions.length ||
        !['read', 'write'].includes(tool.kind)
      )
        return reject('invalid_arguments');
      tools.set(tool.name, tool);
    },
    async handle(
      headers: Headers,
      path: string,
      body: {
        principal: HostPrincipal;
        tool_call?: HostToolCall;
        conversation_id?: string;
      },
    ) {
      const auth = Buffer.from(headers.get('authorization') ?? '');
      const expected = Buffer.from('Bearer ' + config.apiKey);
      if (
        auth.length !== expected.length ||
        !timingSafeEqual(auth, expected) ||
        headers.get('x-omnia-contract-version') !== '1.0.0'
      )
        return reject('unauthorized');
      if (path === '/api/omnia/tools/execute' && body.tool_call)
        return dispatch(body.principal, body.tool_call);
      if (path !== '/api/omnia/context' || !body.conversation_id)
        return reject('invalid_arguments');
      const { user, allowed } = await resolve(body.principal);
      return {
        chat_context: {
          permissions: user.permissions,
          current_page: user.page,
          system_context: user.documentation,
        },
        tools: allowed.map(
          ({
            name,
            description,
            required_permissions,
            input_schema,
            kind,
          }) => ({
            name,
            description:
              kind === 'write'
                ? description + ' (requires separate user confirmation)'
                : description,
            required_permissions,
            input_schema,
          }),
        ),
      };
    },
    // Only accessible to the authenticated host UI, never to the tool endpoint.
    async decide(p: HostPrincipal, id: string, confirm: boolean) {
      if (typeof confirm !== 'boolean') return reject('invalid_arguments');
      await resolve(p);
      return config.actions.decide(p, id, confirm, (a, tx) =>
        dispatch(a.principal, a.call, tx),
      );
    },
  };
}
