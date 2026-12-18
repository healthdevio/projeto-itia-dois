import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { describe, it } from 'node:test';

import {
  DEFAULT_HOST_CONTEXT_LIMITS,
  DEFAULT_HOST_CONTEXT_TIMEOUT_MS,
} from '../../../src/services/host/host-context.config.js';
import { HostContextService } from '../../../src/services/host/host-context.service.js';
import {
  DEFAULT_HOST_EXECUTION_LIMITS,
  DEFAULT_HOST_EXECUTION_TIMEOUT_MS,
} from '../../../src/services/host/host-execution.config.js';
import {
  createHttpHostIntegration,
  loadHostHttpConfig,
} from '../../../src/services/host/host-http-adapter.js';
import { HostToolCatalogService } from '../../../src/services/host/host-tool-catalog.service.js';
import { HostToolExecutionService } from '../../../src/services/host/host-tool-execution.service.js';

const REFERENCE_USER_ID = '00000000-0000-4000-8000-000000000001';
const REFERENCE_ADMIN_ID = '00000000-0000-4000-8000-000000000002';
const REFERENCE_API_KEY = 'local-reference-secret-test-only';

void describe('Host HTTP de referência (integração local)', () => {
  void it('filtra grants por perfil, revalida execução e serve dados sintéticos por HTTP', async () => {
    const moduleUrl = new URL(
      '../../../../examples/host-reference/server.mjs',
      import.meta.url,
    );
    const { createReferenceHostServer } = (await import(moduleUrl.href)) as {
      createReferenceHostServer: (
        env: NodeJS.ProcessEnv,
      ) => import('node:http').Server;
    };
    const server = createReferenceHostServer({
      HOST_REFERENCE_API_KEY: REFERENCE_API_KEY,
      HOST_REFERENCE_ADMIN_USER_ID: REFERENCE_ADMIN_ID,
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });

    try {
      const address = server.address() as AddressInfo;
      const config = loadHostHttpConfig({
        NODE_ENV: 'test',
        HOST_HTTP_BASE_URL: `http://127.0.0.1:${address.port}`,
        HOST_HTTP_API_KEY: REFERENCE_API_KEY,
        HOST_HTTP_ALLOWED_INTERNAL_HOSTS: '127.0.0.1',
      });
      const host = createHttpHostIntegration(config);
      const hostContext = new HostContextService(
        host,
        DEFAULT_HOST_CONTEXT_LIMITS,
        DEFAULT_HOST_CONTEXT_TIMEOUT_MS,
      );
      const catalogService = new HostToolCatalogService(hostContext);
      const executionService = new HostToolExecutionService(
        host,
        catalogService,
        DEFAULT_HOST_EXECUTION_LIMITS,
        DEFAULT_HOST_EXECUTION_TIMEOUT_MS,
      );
      const conversationId = 'reference-conversation';
      const commonIdentity = { userId: REFERENCE_USER_ID };
      const adminIdentity = { userId: REFERENCE_ADMIN_ID };
      const commonCatalog = await catalogService.getAvailableTools({
        identity: commonIdentity,
        conversationId,
      });
      const adminCatalog = await catalogService.getAvailableTools({
        identity: adminIdentity,
        conversationId,
      });

      assert.ok(
        commonCatalog.tools.some((tool) => tool.name === 'explain_module'),
      );
      assert.ok(commonCatalog.tools.some((tool) => tool.name === 'get_report'));
      assert.equal(
        commonCatalog.tools.some((tool) => tool.name === 'list_admin_reports'),
        false,
      );
      assert.ok(
        adminCatalog.tools.some((tool) => tool.name === 'list_admin_reports'),
      );

      const commonExplanation = await executionService.executeToolCall({
        identity: commonIdentity,
        conversationId,
        catalog: commonCatalog,
        toolCall: {
          id: 'call_explain_1',
          tool_name: 'explain_module',
          arguments: { module: 'relatórios' },
          context: { conversation_id: conversationId },
        },
      });
      assert.equal(commonExplanation.success, true);
      if (
        commonExplanation.success &&
        commonExplanation.output !== null &&
        typeof commonExplanation.output === 'object' &&
        !Array.isArray(commonExplanation.output)
      ) {
        assert.equal(typeof commonExplanation.output.explanation, 'string');
        assert.match(
          commonExplanation.output.explanation as string,
          /dados sintéticos/,
        );
      }

      await assert.rejects(
        host.executeTool({
          principal: { user_id: REFERENCE_USER_ID },
          tool_call: {
            id: 'call_admin_denied',
            tool_name: 'list_admin_reports',
            arguments: {},
            context: { conversation_id: conversationId },
          },
        }),
        (error: unknown) =>
          error instanceof Error &&
          'code' in error &&
          error.code === 'forbidden',
      );

      const adminReports = await executionService.executeToolCall({
        identity: adminIdentity,
        conversationId,
        catalog: adminCatalog,
        toolCall: {
          id: 'call_admin_list_1',
          tool_name: 'list_admin_reports',
          arguments: {},
          context: { conversation_id: conversationId },
        },
      });
      assert.equal(adminReports.success, true);
      if (
        adminReports.success &&
        adminReports.output !== null &&
        typeof adminReports.output === 'object' &&
        !Array.isArray(adminReports.output)
      ) {
        assert.equal(Array.isArray(adminReports.output.reports), true);
      }
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});
