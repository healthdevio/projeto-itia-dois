// Apenas para a verificação local com os dois bancos de teste.
import { IAOrchestrator } from '../../packages/omnia-ai/orchestration/ia-orchestrator.js';
import { createRestChatDataSource } from '../../chat-omnia/src/transport/rest/restChatDataSource.ts';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
export const planner = new IAOrchestrator({
  async createToolCall({ tool, conversationId, requestId }) {
    console.log('PLAN', tool.name);
    return {
      id: requestId,
      tool_name: tool.name,
      context: { conversation_id: conversationId },
      arguments:
        {
          list_calendar_events: { day: 'today' },
          list_pending_tasks: { status: 'pending' },
          create_task: { title: 'TesteOmniaBravo' },
          create_event: {
            title: 'TesteOmniaAlfa',
            start_at:
              new Date(Date.now() - 10800000).toISOString().slice(0, 10) +
              'T13:00:00-03:00',
            end_at:
              new Date(Date.now() - 10800000).toISOString().slice(0, 10) +
              'T14:00:00-03:00',
          },
        }[tool.name] ?? {},
    };
  },
});
export async function checkAgenda(
  core: string,
  register: (row: Record<string, unknown>) => Promise<void>,
) {
  const cwd = resolve('../../../AgendaLec/server');
  const { prepareAgenda } = await import(
    pathToFileURL(resolve(cwd, 'test/omnia-fixture.js')).href
  );
  let stop: (() => Promise<void>) | undefined;
  try {
    const {
      a,
      env,
      origin: realOrigin,
    } = await prepareAgenda(
      process.env.AGENDA_TEST_URL,
      (fn: () => Promise<void>) => {
        stop = fn;
      },
    );
    const [row] = JSON.parse(
      readFileSync('../docker/pw2c/registry.example.json', 'utf8'),
    );
    row.baseUrl = realOrigin;
    row.origins = [realOrigin];
    row.keys[0].secret = 'OMNIA_SECRET_AGENDALEC_TEST_SIGN';
    process.env[row.keys[0].secret] = env.OMNIA_GATEWAY_KEY;
    process.env[row.apiKey] = env.OMNIA_HOST_KEY;
    await register(row);
    const message = (message: string) => ({
      request_id: randomUUID(),
      message_id: randomUUID(),
      message,
      origin: 'frontend',
    });
    const transport = createRestChatDataSource({
      baseUrl: core,
      fetcher: async (url, init) => {
        const { token } = await (
          await a.client('omnia/token', { page: 'calendar' })
        ).json();
        const headers = new Headers(init?.headers);
        headers.set('X-Omnia-Tenant-Token', token);
        const result = await fetch(url, { ...init, headers });

        return result;
      },
    });
    const x = await transport.sendMessage(
      message('Crie uma tarefa TesteOmniaBravo'),
    );
    assert.match(x.ai_response, /aguarda/);
    const [proposal] = await (await a.client('omnia/pending')).json();
    assert.equal(
      (await a.client('omnia/decide', { id: proposal.id, confirm: true }))
        .status,
      200,
    );
    assert.match(
      (
        await transport.sendMessageStreaming(
          message('Quais minhas tarefas pendentes?'),
          () => {},
        )
      ).ai_response,
      /TesteOmniaBravo/,
    );
    console.log('PASS REST + SSE AgendaLec');
    const { chromium } = await import(process.env.OMNIA_TEST_PLAYWRIGHT!);
    const browser = await chromium.launch({
      executablePath: process.env.OMNIA_CHROMIUM,
      headless: true,
    });
    try {
      const page = await browser.newPage({
        permissions: ['local-network-access'],
      });
      page.setDefaultTimeout(17000);
      await page.context().addCookies(
        a.cookie.split('; ').map((v: string) => ({
          name: v.split('=')[0],
          value: v.substring(v.indexOf('=') + 1),
          url: realOrigin,
          httpOnly: true,
        })),
      );
      await page.route(
        realOrigin + '/**',
        (route: {
          request(): { url(): string };
          continue(): Promise<void>;
          fulfill(options: {
            contentType?: string;
            body?: string;
            path?: string;
          }): Promise<void>;
        }) => {
          const p = new URL(route.request().url()).pathname;
          if (p.startsWith('/api/')) return route.continue();
          const f = resolve(
            cwd,
            '../dist',
            p.startsWith('/assets/') || p === '/theme.js'
              ? p.slice(1)
              : 'index.html',
          );
          if (f.endsWith('index.html'))
            return route.fulfill({
              contentType: 'text/html',
              body: readFileSync(f, 'utf8').replace(
                'https://projeto-itia-dois.cloud.grupopw2c.com.br',
                core,
              ),
            });
          return route.fulfill({ path: f });
        },
      );
      const loaded = page.waitForResponse(
        (r: { url(): string; status(): number }) =>
          r.url().endsWith('/api/omnia/config') && r.status() === 200,
      );
      await page.goto(realOrigin + '/calendar');
      await (await loaded).finished();
      await page.waitForTimeout(800);
      const history = page.waitForResponse(
        (r: { url(): string; status(): number }) =>
          r.url().endsWith('/api/conversations/current') && r.status() === 200,
      );
      await page.locator('#omnia-embed-button').click();
      const frame = page.frameLocator('#omnia-embed-frame');
      const input = frame.locator('textarea').first();
      await (await history).finished();
      await input.waitFor();
      await page
        .frames()
        .find((f: { url(): string }) => f.url().startsWith(core))
        .waitForLoadState('networkidle');
      await input.fill('Crie um compromisso TesteOmniaAlfa hoje das 13 às 14');
      await frame.locator('form button[aria-disabled=false]').click();
      await page.getByText('Confirmar alteração', { exact: true }).click();
      await page
        .locator('dialog[aria-labelledby=omnia-review]')
        .waitFor({ state: 'detached' });
      await page
        .getByText('TesteOmniaAlfa', { exact: false })
        .first()
        .waitFor();
      console.log('PASS AgendaLec calendar embed + refresh');
      assert.match(
        (await transport.sendMessage(message('Quais meus compromissos hoje?')))
          .ai_response,
        /TesteOmniaAlfa/,
      );
      console.log('PASS calendar REST');
    } finally {
      await browser.close();
    }
  } finally {
    await stop?.();
  }
}
