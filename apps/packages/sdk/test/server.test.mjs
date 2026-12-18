import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createOmniaHost, openApiRead, mcpRead } from '../dist/server/index.js';

const schema = {
  type: 'object',
  properties: {},
  required: [],
  additionalProperties: false,
};
const policy = {
  name: 'list',
  approved: true,
  risk: 'low',
  permission: 'items.read',
  description: 'List items',
  reviewedSchema: schema,
  validInput: (v) => Object.keys(v).length === 0,
  validOutput: Array.isArray,
};
const spec = { paths: { '/list': { get: { operationId: 'list' } } } };
test('OpenAPI and MCP require selection, approval and a matching schema', async () => {
  const execute = async () => ['one'];
  assert.throws(() => openApiRead(spec, '/other', policy, execute));
  assert.throws(() =>
    openApiRead(spec, '/list', { ...policy, approved: false }, execute),
  );
  assert.throws(() =>
    mcpRead(
      { name: 'list', inputSchema: { ...schema, additionalProperties: true } },
      policy,
      {},
    ),
  );
  const read = openApiRead(spec, '/list', policy, execute);
  assert.deepEqual(await read.execute({}, {}), ['one']);
  const op = { name: 'list', inputSchema: schema };
  const mcp = mcpRead(op, policy, {
    callTool: async (p, name) => ({ structuredContent: [p.user_id, name] }),
  });
  op.name = 'delete';
  assert.deepEqual(await mcp.execute({ user_id: 'u' }, {}), ['u', 'list']);
});
test('service authentication, argument validation and permission recheck', async () => {
  const apiKey = randomBytes(32).toString('hex');
  let permissions = ['items.read'];
  const host = createOmniaHost({
    apiKey,
    integration: 'i',
    system: 's',
    tenant: 't',
    resolve: async () => ({ permissions }),
  });
  host.registerTool(openApiRead(spec, '/list', policy, async () => ['data']));
  const headers = new Headers({
    authorization: 'Bearer ' + apiKey,
    'x-omnia-contract-version': '1.0.0',
  });
  const principal = {
    integration_id: 'i',
    user_id: 'u',
    session_id: 'ss',
    host_id: 's',
    tenant_id: 't',
  };
  const ctx = { principal, conversation_id: 'c' };
  await assert.rejects(host.handle(new Headers(), '/api/omnia/context', ctx));
  assert.equal(
    (await host.handle(headers, '/api/omnia/context', ctx)).tools.length,
    1,
  );
  const call = (args) =>
    host.handle(headers, '/api/omnia/tools/execute', {
      principal,
      tool_call: {
        id: '1',
        tool_name: 'list',
        arguments: args,
        context: { conversation_id: 'c' },
      },
    });
  await assert.rejects(call({ permission: 'admin' }));
  assert.deepEqual(await call({}), ['data']);
  permissions = [];
  await assert.rejects(call({}));
});
