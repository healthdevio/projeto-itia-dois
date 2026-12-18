import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  HostIntegrationError,
  type HostContextRequest,
  type HostToolExecutionRequest,
} from '../../../src/models/host-integration.js';
import {
  createHttpHostIntegration,
  loadHostHttpConfig,
} from '../../../src/services/host/host-http-adapter.js';
import { createConfiguredHostIntegration } from '../../../src/services/host/host-integration.provider.js';

void describe('adaptador HTTP do Host', () => {
  void it('distingue loopback de um domínio com prefixo numérico', () => {
    const config = (hostname: string) =>
      loadHostHttpConfig({
        NODE_ENV: 'development',
        HOST_HTTP_BASE_URL: `http://${hostname}:4319`,
        HOST_HTTP_API_KEY: 'test-only',
      });
    assert.throws(() => config('127.example.test'), /HTTPS/);
    for (const host of ['127.0.0.1', '127.0.0.2', '[::1]', 'localhost']) {
      assert.doesNotThrow(() => config(host));
    }
  });

  void it('envia identidade e execução a caminhos fixos sem encaminhar o AbortSignal', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const integration = createHttpHostIntegration(
      {
        baseUrl: new URL('https://host.example.test/base'),
        apiKey: 'server-secret-test',
        maxResponseBytes: 1024,
        allowedInternalHosts: new Set(),
      },
      async (url, init) => {
        const requestUrl =
          typeof url === 'string'
            ? url
            : url instanceof URL
              ? url.href
              : url.url;
        calls.push({ url: requestUrl, init });
        return new Response(
          JSON.stringify(
            requestUrl.endsWith('/context')
              ? { chat_context: { permissions: ['reports.read'] }, tools: [] }
              : { status: 'ready' },
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
      async () => ['8.8.8.8'],
    );
    const controller = new AbortController();
    const contextRequest: HostContextRequest = {
      principal: { user_id: 'user-1' },
      conversation_id: 'conversation-1',
      signal: controller.signal,
    };
    const executeRequest: HostToolExecutionRequest = {
      principal: contextRequest.principal,
      tool_call: {
        id: 'call-1',
        tool_name: 'get_report',
        arguments: { reportId: 'R-1' },
        context: { conversation_id: 'conversation-1' },
      },
      signal: controller.signal,
    };

    assert.deepEqual(
      await integration.loadConversationContext(contextRequest),
      { chat_context: { permissions: ['reports.read'] }, tools: [] },
    );
    assert.deepEqual(await integration.executeTool(executeRequest), {
      status: 'ready',
    });
    assert.deepEqual(
      calls.map(({ url }) => url),
      [
        'https://host.example.test/api/omnia/context',
        'https://host.example.test/api/omnia/tools/execute',
      ],
    );
    for (const { init } of calls) {
      assert.ok(init);
      assert.ok(init.headers);
      const headers = init.headers as Record<string, string>;
      assert.equal(init?.redirect, 'error');
      assert.equal(headers.Authorization, 'Bearer server-secret-test');
      assert.equal(headers['X-Omnia-Contract-Version'], '1.0.0');
      assert.equal(typeof init.body, 'string');
      assert.equal((init.body as string).includes('signal'), false);
    }
  });

  void it('mapeia falhas HTTP a códigos Host sem vazar corpo remoto', async () => {
    const integration = createHttpHostIntegration(
      {
        baseUrl: new URL('https://host.example.test'),
        apiKey: 'secret',
        maxResponseBytes: 1024,
        allowedInternalHosts: new Set(),
      },
      async () => new Response('private upstream detail', { status: 403 }),
      async () => ['8.8.8.8'],
    );
    await assert.rejects(
      integration.loadConversationContext({
        principal: { user_id: 'user-1' },
        conversation_id: 'conversation-1',
      }),
      (error: unknown) =>
        error instanceof HostIntegrationError &&
        error.code === 'forbidden' &&
        !error.message.includes('private upstream detail'),
    );
  });

  void it('bloqueia DNS privado e metadata sem allowlist interna exata', async () => {
    let requests = 0;
    const integration = createHttpHostIntegration(
      {
        baseUrl: new URL('https://host.example.test'),
        apiKey: 'secret',
        maxResponseBytes: 1024,
        allowedInternalHosts: new Set(),
      },
      async () => {
        requests++;
        return new Response('{}');
      },
      async () => ['10.2.3.4'],
    );
    await assert.rejects(
      integration.loadConversationContext({
        principal: { user_id: 'u' },
        conversation_id: 'c',
      }),
      HostIntegrationError,
    );
    assert.equal(requests, 0);
    const metadata = createHttpHostIntegration(
      {
        baseUrl: new URL('https://metadata.test'),
        apiKey: 'secret',
        maxResponseBytes: 1024,
        allowedInternalHosts: new Set(['metadata.test']),
      },
      async () => {
        requests++;
        return new Response('{}');
      },
      async () => ['169.254.169.254'],
    );
    await assert.rejects(
      metadata.loadConversationContext({
        principal: { user_id: 'u' },
        conversation_id: 'c',
      }),
      HostIntegrationError,
    );
    assert.equal(requests, 0);
  });

  void it('limita o corpo JSON e rejeita URL remota em HTTP sem exceção local explícita', async () => {
    const integration = createHttpHostIntegration(
      {
        baseUrl: new URL('https://host.example.test'),
        apiKey: 'secret',
        maxResponseBytes: 8,
        allowedInternalHosts: new Set(),
      },
      async () =>
        new Response(JSON.stringify({ larger: 'than the configured limit' }), {
          status: 200,
        }),
      async () => ['8.8.8.8'],
    );
    await assert.rejects(
      integration.loadConversationContext({
        principal: { user_id: 'user-1' },
        conversation_id: 'conversation-1',
      }),
      (error: unknown) =>
        error instanceof HostIntegrationError &&
        error.message.includes('limite configurado'),
    );
    assert.throws(
      () =>
        loadHostHttpConfig({
          HOST_HTTP_BASE_URL: 'http://host.example.test',
          HOST_HTTP_API_KEY: 'secret',
          NODE_ENV: 'production',
        }),
      /HTTPS/,
    );
  });

  void it('mantém host_unavailable quando nenhum adaptador está configurado', async () => {
    const integration = createConfiguredHostIntegration({});
    await assert.rejects(
      integration.loadConversationContext({
        principal: { user_id: 'user-1' },
        conversation_id: 'conversation-1',
      }),
      (error: unknown) =>
        error instanceof HostIntegrationError &&
        error.code === 'host_unavailable',
    );
  });
});
