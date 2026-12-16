import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defineHostAdapter, HostIntegrationError } from '../dist/host/index.js';

test('defines an adapter that supplies context and executes a tool', async () => {
  const adapter = defineHostAdapter({
    async loadConversationContext(request) {
      assert.equal(request.conversation_id, 'conversation-1');
      return { chat_context: {}, tools: [] };
    },
    async executeTool(request) {
      assert.equal(request.tool_call.id, 'tool-call-1');
      return { ok: true };
    },
  });
  assert.deepEqual(
    await adapter.loadConversationContext({
      principal: { user_id: 'user-1' },
      conversation_id: 'conversation-1',
    }),
    { chat_context: {}, tools: [] },
  );
  assert.deepEqual(
    await adapter.executeTool({
      principal: { user_id: 'user-1' },
      tool_call: {
        id: 'tool-call-1',
        tool_name: 'sample',
        arguments: {},
        context: { conversation_id: 'conversation-1' },
      },
    }),
    { ok: true },
  );
});

test('rejects an incomplete Host adapter and exposes typed Host errors', () => {
  assert.throws(() => defineHostAdapter({}), TypeError);
  const error = new HostIntegrationError('timeout', 'Host timed out');
  assert.equal(error.name, 'HostIntegrationError');
  assert.equal(error.code, 'timeout');
});
