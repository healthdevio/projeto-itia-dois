import type {
  HostPermissionCode,
  HostPrincipal,
  HostToolOutput,
} from '../host/index.js';

type External = { name: string; inputSchema: Record<string, unknown> };
type ReviewedRead = {
  name: string;
  description: string;
  approved: true;
  risk: 'low';
  permission: HostPermissionCode;
  reviewedSchema: Record<string, unknown>;
  validInput: (value: unknown) => boolean;
  validOutput: (value: unknown) => boolean;
};

// Bind the operation and client at deployment time. Never follow URLs or $refs in the document.
function bind(
  operation: External,
  policy: ReviewedRead,
  execute: (
    principal: HostPrincipal,
    input: Record<string, unknown>,
  ) => Promise<HostToolOutput>,
) {
  if (
    policy.approved !== true ||
    policy.risk !== 'low' ||
    !policy.permission ||
    operation.name !== policy.name ||
    operation.inputSchema.type !== 'object' ||
    operation.inputSchema.additionalProperties !== false ||
    JSON.stringify(operation.inputSchema) !==
      JSON.stringify(policy.reviewedSchema) ||
    JSON.stringify(operation.inputSchema).includes('"$ref"')
  )
    throw Error('Operation requires review');
  return {
    kind: 'read' as const,
    name: policy.name,
    description: policy.description,
    input_schema: policy.reviewedSchema,
    required_permissions: [policy.permission],
    validInput: policy.validInput,
    validOutput: policy.validOutput,
    execute,
  };
}
type Query = {
  in: string;
  name: string;
  schema: Record<string, unknown>;
  required?: boolean;
};
type Specification = {
  paths: Record<
    string,
    {
      parameters?: Query[];
      get?: {
        operationId: string;
        parameters?: Query[];
        requestBody?: unknown;
      };
    }
  >;
};
export function openApiRead(
  spec: Specification,
  path: string,
  policy: ReviewedRead,
  client: Parameters<typeof bind>[2],
) {
  const route = spec.paths[path];
  const operation = route?.get;
  if (
    !operation ||
    operation.requestBody ||
    route.parameters ||
    path.includes('{')
  )
    throw Error('Only reviewed GET query operations are supported');
  const params = operation.parameters ?? [];
  if (
    params.some(
      (p) =>
        p.in !== 'query' ||
        !p.schema ||
        !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(p.name),
    ) ||
    new Set(params.map((p) => p.name)).size !== params.length
  )
    throw Error('Invalid parameters');
  return bind(
    {
      name: operation.operationId,
      inputSchema: {
        type: 'object',
        properties: Object.fromEntries(params.map((p) => [p.name, p.schema])),
        required: params.filter((p) => p.required).map((p) => p.name),
        additionalProperties: false,
      },
    },
    policy,
    client,
  );
}

export function mcpRead(
  operation: External,
  policy: ReviewedRead,
  client: {
    callTool: (
      principal: HostPrincipal,
      name: string,
      input: Record<string, unknown>,
    ) => Promise<{ isError?: boolean; structuredContent?: HostToolOutput }>;
  },
) {
  const name = operation.name;
  return bind(operation, policy, async (p, input) => {
    const result = await client.callTool(p, name, input);
    if (result.isError || result.structuredContent === undefined)
      throw Error('MCP result unavailable');
    return result.structuredContent;
  });
}
