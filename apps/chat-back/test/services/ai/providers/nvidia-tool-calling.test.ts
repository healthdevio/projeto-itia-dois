import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createNvidiaProvider } from '../../../../src/services/ai/providers/nvidia.js';

const budget = {
  NVIDIA_CONTEXT_WINDOW_TOKENS: '1000000',
  NVIDIA_MAX_INPUT_TOKENS: '900000',
  NVIDIA_MAX_OUTPUT_TOKENS: '100000',
  NVIDIA_TOKEN_BUDGET_METHOD: 'utf8-bytes-plus-verified-template-overhead-v1',
  NVIDIA_CHAT_TEMPLATE_OVERHEAD_TOKENS: '128',
  NVIDIA_CHAT_TEMPLATE_OVERHEAD_PER_MESSAGE_TOKENS: '8',
  NVIDIA_REASONING_MODE: 'disabled',
  NVIDIA_REASONING_BUDGET_TOKENS: '0',
};

void describe('NVIDIA native Tool Calling', () => {
  void it('reconstrói argumentos fragmentados e mantém a correlação da ToolCall', async (t) => {
    let bodySent: Record<string, unknown> | undefined;
    const frames = [
      {
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                {
                  index: 0,
                  id: 'call_report_1',
                  type: 'function',
                  function: { name: 'get_', arguments: '{"reportId":' },
                },
              ],
            },
            finish_reason: null,
          },
        ],
      },
      {
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                {
                  index: 0,
                  function: { name: 'report', arguments: '"R-42"}' },
                },
              ],
            },
            finish_reason: null,
          },
        ],
      },
      { choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] },
      '[DONE]',
    ];
    t.mock.method(
      globalThis,
      'fetch',
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        assert.equal(typeof init?.body, 'string');
        bodySent = JSON.parse(init?.body as string) as Record<string, unknown>;
        const encoder = new TextEncoder();
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            for (const frame of frames) {
              controller.enqueue(
                encoder.encode(
                  `data: ${typeof frame === 'string' ? frame : JSON.stringify(frame)}\n\n`,
                ),
              );
            }
            controller.close();
          },
        });
        return new Response(body, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        });
      },
    );

    const provider = createNvidiaProvider({
      ...budget,
      NVIDIA_API_KEY: 'test-key',
      NVIDIA_TOOL_CALLING_ENABLED: '1',
    });
    const call = await provider.createToolCall?.({
      message: 'Mostre o relatório R-42',
      previousMessages: [],
      tool: {
        name: 'get_report',
        description: 'Consulta um relatório autorizado',
        input_schema: {
          type: 'object',
          properties: { reportId: { type: 'string' } },
          required: ['reportId'],
          additionalProperties: false,
        },
      },
      conversationId: 'conversation-42',
      requestId: 'request-42',
    });

    assert.equal(call?.id, 'call_report_1');
    assert.equal(call?.tool_name, 'get_report');
    assert.deepEqual(call?.arguments, { reportId: 'R-42' });
    assert.deepEqual(call?.context, { conversation_id: 'conversation-42' });
    assert.equal(bodySent?.stream, true);
    assert.equal(bodySent?.tool_choice, 'auto');
    assert.equal(bodySent?.temperature, 0);
    const tools = bodySent?.tools as
      Array<{ function: { name: string } }> | undefined;
    assert.equal(tools?.[0]?.function.name, 'get_report');
  });

  void it('não chama um endpoint remoto se Tool Calling estiver desabilitado', async (t) => {
    let wasCalled = false;
    t.mock.method(globalThis, 'fetch', async () => {
      wasCalled = true;
      return new Response('{}');
    });
    const provider = createNvidiaProvider({
      ...budget,
      NVIDIA_API_KEY: 'test-key',
    });
    const result = await provider.createToolCall?.({
      message: 'Mostre o relatório',
      previousMessages: [],
      tool: {
        name: 'get_report',
        description: 'Consulta relatório',
        input_schema: { type: 'object' },
      },
      conversationId: 'conversation-1',
      requestId: 'request-1',
    });
    assert.equal(result, undefined);
    assert.equal(wasCalled, false);
  });

  void it('trata HTTP 400 de endpoint sem suporte como ausência de ToolCall', async (t) => {
    t.mock.method(
      globalThis,
      'fetch',
      async () => new Response('unsupported tool_choice', { status: 400 }),
    );
    const provider = createNvidiaProvider({
      ...budget,
      NVIDIA_API_KEY: 'test-key',
      NVIDIA_TOOL_CALLING_ENABLED: '1',
    });
    const result = await provider.createToolCall?.({
      message: 'Mostre o relatório',
      previousMessages: [],
      tool: {
        name: 'get_report',
        description: 'Consulta relatório',
        input_schema: { type: 'object' },
      },
      conversationId: 'conversation-1',
      requestId: 'request-1',
    });
    assert.equal(result, undefined);
  });
});
