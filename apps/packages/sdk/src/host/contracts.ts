import type { ChatConfig } from '../contracts.js';

/** Host identity derived and validated by the backend. Never create it from client input. */
export interface HostPrincipal {
  user_id: string;
  /** Only for a server-authenticated account. Never a cookie or token. */
  host_id?: string;
  session_id?: string;
  tenant_id?: string;
  integration_id?: string;
  page?: string;
}

export type HostErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'invalid_arguments'
  | 'timeout'
  | 'host_unavailable'
  | 'unknown';

export interface HostContextRequest {
  principal: HostPrincipal;
  conversation_id: string;
  signal?: AbortSignal;
}

export type HostPermissionCode = `${string}.${string}`;

export interface HostChatContext {
  user?: Record<string, unknown>;
  profile?: Record<string, unknown>;
  preferences?: ChatConfig;
  session?: Record<string, unknown>;
  current_page?: string;
  permissions?: HostPermissionCode[];
  system_context?: string;
}

export interface HostTool {
  name: string;
  description: string;
  input_schema: boolean | Record<string, unknown>;
  required_permissions: HostPermissionCode[];
}

export interface HostConversationContext {
  chat_context: HostChatContext;
  tools: HostTool[];
}

export interface HostToolCall {
  id: string;
  tool_name: string;
  arguments: Record<string, unknown>;
  context: { conversation_id: string };
}

export interface HostToolExecutionRequest {
  principal: HostPrincipal;
  tool_call: HostToolCall;
  signal?: AbortSignal;
}

export type HostToolOutput =
  | string
  | number
  | boolean
  | null
  | HostToolOutput[]
  | { [key: string]: HostToolOutput };

export interface HostAdapter {
  loadConversationContext(
    request: HostContextRequest,
  ): Promise<HostConversationContext>;
  executeTool(request: HostToolExecutionRequest): Promise<HostToolOutput>;
}
