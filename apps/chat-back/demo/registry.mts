import { checkRetention } from './retention.js';
import { createServer as httpsServer } from 'node:https';
import { snippet } from '../../chat-omnia/src/embed/installation.ts';
// Local fixture. Run via demo/run.ps1, never against an existing database.
import type {} from '../../packages/sdk/src/embed.js';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { IAOrchestrator } from '../../packages/omnia-ai/orchestration/ia-orchestrator.js';
import type { HostPermissionCode } from '../../packages/sdk/src/host/contracts.js';
type BrowserResponse = {
  url(): string;
  status(): number;
  request(): { method(): string };
};
import { Test } from '@nestjs/testing';
import { createServer } from 'node:http';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module.js';
import { CoreLifecycleService } from '../src/core-lifecycle.service.js';
import { closeDatabase } from '../src/db/client.js';
import { MessageProcessingService } from '../src/services/message-processing/message-processing.service.js';
import { HostContextService } from '../src/services/host/host-context.service.js';
import { HostToolCatalogService } from '../src/services/host/host-tool-catalog.service.js';
import { HostToolExecutionService } from '../src/services/host/host-tool-execution.service.js';

import { loadCanonicalGuidance } from '../../packages/knowledge/canonical/source.js';
import { db, closeDb } from '../../packages/knowledge/src/db/index.js';
import {
  knowledgeBases,
  knowledgeBaseReleases,
  knowledgeDocuments,
  knowledgeChunks,
} from '../../packages/knowledge/src/db/schema.js';
import { validateKnowledgeRelease } from '../../packages/knowledge/ingestion/release-pipeline.js';
import { publishKnowledgeRelease } from '../../packages/knowledge/rag/release-publisher.js';
import { searchSimilarChunksByEmbedding } from '../../packages/knowledge/vector-store/similarity-search.js';
import {
  createOmniaHost,
  postgresActions,
  issueEmbedToken,
} from '../../packages/sdk/src/server/index.js';
import { verifyEmbedToken } from '../src/middleware/identity.js';
import { createRestChatDataSource } from '../../chat-omnia/src/transport/rest/restChatDataSource.ts';

const url = new URL(process.env.DATABASE_URL!);
if (
  url.hostname !== '127.0.0.1' ||
  url.pathname !== '/omnia_demo' ||
  process.env.NODE_ENV !== 'test'
)
  throw Error('Use demo/run.ps1');
const pool = new Pool({ connectionString: url.href });
await pool.query(readFileSync('../packages/sdk/actions.sql', 'utf8'));
await pool.query(
  'CREATE TABLE demo_records (system text,tenant text,subject text,label text)',
);
const widget = process.argv.includes('--widget');
const tls = widget
  ? {
      key: readFileSync(process.env.OMNIA_DEMO_KEY!),
      cert: readFileSync(process.env.NODE_EXTRA_CA_CERTS!),
    }
  : undefined;
const protocol = widget ? 'https://' : 'http://';
const actions = postgresActions(pool);
const embedding = Array.from({ length: 2048 }, (_, i) => (i === 0 ? 1 : 0));
async function publish(hostId: string | null, content: string) {
  const [base] = await db
    .insert(knowledgeBases)
    .values({
      name: hostId ?? 'Global',
      scope: hostId ? 'host' : 'global',
      hostId,
    })
    .returning();
  const [release] = await db
    .insert(knowledgeBaseReleases)
    .values({ knowledgeBaseId: base.id, version: 'demo-1' })
    .returning();
  const [doc] = await db
    .insert(knowledgeDocuments)
    .values({
      knowledgeBaseId: base.id,
      releaseId: release.id,
      sourceKey: hostId ? hostId + '/guide' : 'omnia/global/core-guidance',
      role: hostId ? 'complementary' : 'mandatory_global_guidance',
      sourceVersion: 'demo-1',
      contentHash: createHash('sha256').update(content).digest('hex'),
      metadata: {
        __omnia_knowledge_ingestion: {
          maxChunkChars: Math.max(4000, content.length),
        },
      },
      title: 'Guide',
      content,
    })
    .returning();
  await db.insert(knowledgeChunks).values({
    documentId: doc.id,
    content,
    chunkIndex: 0,
    metadata: { category: doc.role },
    embedding,
  });
  await validateKnowledgeRelease(release.id);
  await publishKnowledgeRelease(base.id, release.id);
}
await publish(null, (await loadCanonicalGuidance()).text);
const secret = () => randomBytes(32).toString('hex');
const dir = mkdtempSync(resolve(tmpdir(), 'omnia-registry-'));
const file = resolve(dir, 'hosts.json');
Object.assign(process.env, {
  HOST_ADAPTER: 'registry',
  HOST_CONTEXT_ENABLED: '1',
  KNOWLEDGE_HOST_DEPLOYMENT_MODE: 'shared',
  OMNIA_REGISTRY_FILE: file,
  SESSION_SECRET: secret(),
});
const local = '127.0.0.1';
const core = widget ? 'https://localhost:43100' : protocol + '127.0.0.1:43100';
const entries: Record<string, unknown>[] = [];
const servers: ReturnType<typeof createServer>[] = [];
async function host(
  system: string,
  port: number,
  resource: string,
  secondary: string,
  seed: string,
  guide: string,
) {
  const tenant = widget && system === 'crm' ? 'beta' : 'alpha',
    integration = system + '_' + tenant,
    origin = protocol + local + ':' + port;
  const key = 'OMNIA_SECRET_' + system.toUpperCase();
  const signing = (process.env[key + '_SIGN'] = secret());
  const apiKey = (process.env[key] = secret());
  const p = {
    integration_id: integration,
    host_id: system,
    tenant_id: tenant,
    user_id: 'demo',
    session_id: randomUUID(),
  };
  const claims = {
    system,
    tenant,
    subject: p.user_id,
    session: p.session_id,
    origin,
    kid: 'current',
    page: resource,
  };
  const grants: HostPermissionCode[] = [
    `${resource}.read`,
    `${secondary}.read`,
    `${resource}.create`,
  ];
  const host = createOmniaHost({
    integration,
    system,
    tenant,
    actions,
    apiKey,
    resolve: async (principal) =>
      principal.session_id === p.session_id && principal.user_id === p.user_id
        ? {
            permissions: grants,
            page: principal.page === secondary ? secondary : resource,
          }
        : null,
  });
  const list = async () => [
    seed,
    ...(
      await pool.query(
        'SELECT label FROM demo_records WHERE system=$1 AND tenant=$2 AND subject=$3',
        [system, tenant, p.user_id],
      )
    ).rows.map((r) => r.label),
  ];
  for (const name of [resource, secondary]) {
    host.registerTool({
      kind: 'read',
      name: 'list_' + name,
      description: 'Consultar ' + name,
      required_permissions: [`${name}.read`],
      input_schema: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      validInput: (v) =>
        !!v &&
        typeof v === 'object' &&
        !Array.isArray(v) &&
        !Object.keys(v).length,
      validOutput: (v) =>
        Array.isArray(v) && v.every((x) => typeof x === 'string'),
      execute: async () =>
        name === resource ? list() : [secondary + ' de teste'],
    });
  }
  host.registerTool({
    kind: 'write',
    name: 'create_' + resource,
    resource,
    description: 'Criar registro em ' + resource,
    required_permissions: [`${resource}.create`],
    input_schema: {
      type: 'object',
      properties: { label: { type: 'string', minLength: 1, maxLength: 80 } },
      required: ['label'],
      additionalProperties: false,
    },
    validInput: (v) =>
      !!v &&
      typeof v === 'object' &&
      Object.keys(v).length === 1 &&
      'label' in v &&
      typeof v.label === 'string' &&
      v.label.length > 0 &&
      v.label.length <= 80,
    validOutput: (v) => v === true,
    preview: async (_, v) =>
      'Adicionar 1 registro em ' +
      resource +
      ' nesta conta. O nome será ' +
      v.label,
    execute: async (_, v, tx) => {
      await tx.query('INSERT INTO demo_records VALUES ($1,$2,$3,$4)', [
        system,
        tenant,
        p.user_id,
        v.label,
      ]);
      return true;
    },
  });
  const tools = ['list_' + resource, 'list_' + secondary, 'create_' + resource];
  const agentId = randomUUID();
  // Only opaque handles leave the demo server. Each Host keeps its own session store.
  const sessions = new Map<string, number>();
  const cookiePrefix = '__Host-demo_' + system + '=';
  const digest = (id: string) => createHash('sha256').update(id).digest('hex');
  function startSession() {
    const now = Date.now();
    for (const [key, until] of sessions) {
      if (until <= now) sessions.delete(key);
    }
    const id = randomUUID();
    sessions.set(digest(id), now + 900_000);
    return (
      cookiePrefix +
      id +
      '; HttpOnly; SameSite=Strict; Secure; Path=/; Max-Age=900'
    );
  }
  function hasSession(header: string | undefined) {
    const value = header
      ?.split(/;\s*/)
      .find((part) => part.startsWith(cookiePrefix));
    if (!value || expired) return false;
    return (
      (sessions.get(digest(value.slice(cookiePrefix.length))) ?? 0) > Date.now()
    );
  }
  const row = {
    widgetAgents: widget
      ? [{ id: agentId, name: system, active: true, origins: [origin] }]
      : [],
    id: integration,
    system,
    tenant,
    name: system,
    version: '1.0.0',
    origins: [origin],
    active: true,
    knowledge: 'host_' + integration,
    baseUrl: origin,
    apiKey: key,
    keys: [{ kid: 'current', secret: key + '_SIGN' }],
    tools,
    maxTools: 3,
    allowInternalNetwork: true,
  };
  await publish(row.knowledge, guide);
  entries.push(row);
  let expired = false;
  const code = widget
    ? snippet(
        {
          id: agentId,
          name: system,
          hostName: system,
          active: true,
          system,
          origins: [origin],
          requiresPublication: true,
          published: true,
        },
        origin,
        core,
        {
          theme: 'auto',
          position: 'bottom-right',
          title: 'Chat Omnia',
          label: 'Abrir chat Omnia',
        },
      )
    : '';
  const server = tls ? httpsServer(tls) : createServer();
  server.on('request', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');
    try {
      if (req.headers.host !== local + ':' + port) throw Error();
      if (widget && req.method === 'GET' && req.url === '/instalar') {
        res.setHeader('Set-Cookie', startSession());
        res.setHeader('Content-Type', 'text/html;charset=utf-8');
        res.setHeader(
          'Content-Security-Policy',
          `frame-ancestors 'none'; frame-src ${core}`,
        );
        return res.end(`<meta name="viewport" content="width=device-width"><iframe allow="clipboard-write" style="position:fixed;inset:0;width:100%;height:100%;border:0" src="${core}/instalar?embed=1&agentId=${agentId}&system=${system}&parentOrigin=${encodeURIComponent(origin)}"></iframe><script>
        const frame=document.querySelector('iframe')
        onmessage=async e=>{
          if(e.origin!=='${core}'||e.source!==frame.contentWindow||e.data?.type!=='omnia:request')return
          const token=await fetch('/token',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}).then(r=>r.json())
          e.source.postMessage({type:'omnia:credential',id:e.data.id,token},e.origin)
        }</script>`);
      }
      if (req.method === 'GET' && req.url === '/') {
        if (widget) res.setHeader('Set-Cookie', startSession());
        res.setHeader('Content-Type', 'text/html;charset=utf-8');
        res.setHeader(
          'Content-Security-Policy',
          `frame-ancestors 'none'; frame-src ${core}`,
        );
        return res.end(
          readFileSync('demo/host.html', 'utf8')
            .replace(
              '<!-- WIDGET_SCRIPT -->',
              widget
                ? code
                : '<script src="http://127.0.0.1:43100/embed.js" data-system-id="SYSTEM"></script>',
            )
            .replaceAll('SYSTEM', system)
            .replaceAll('PRIMARY', resource)
            .replaceAll('SECONDARY', secondary),
        );
      }
      if (req.method !== 'POST') throw Error();
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 16384) throw Error();
      }
      const body = JSON.parse(raw);
      if (widget && req.url?.startsWith('/api/omnia/widget-token/')) {
        if (
          req.url !== '/api/omnia/widget-token/' + agentId ||
          req.headers.origin !== origin ||
          req.headers['content-type'] !== 'application/json' ||
          !hasSession(req.headers.cookie)
        )
          throw Error();
        return res.end(
          JSON.stringify({
            token: issueEmbedToken(
              {
                ...claims,
                agentId,
                page: body.page === secondary ? secondary : resource,
              },
              signing,
            ),
          }),
        );
      }
      if (req.url?.startsWith('/api/omnia/'))
        return res.end(
          JSON.stringify(
            await host.handle(
              new Headers(req.headers as Record<string, string>),
              req.url,
              body,
            ),
          ),
        );
      if (
        req.headers.origin !== origin ||
        req.headers['content-type'] !== 'application/json'
      )
        throw Error();
      if (widget && !hasSession(req.headers.cookie)) throw Error();
      if (req.url === '/token')
        return res.end(
          JSON.stringify(
            issueEmbedToken(
              {
                ...claims,
                ...(widget
                  ? { agentId, purpose: 'widget-installation' as const }
                  : {}),
                page: body.page === secondary ? secondary : resource,
              },
              signing,
            ),
          ),
        );
      if (req.url === '/state')
        return res.end(
          JSON.stringify({
            items: await list(),
            pending: await actions.pending(p),
          }),
        );
      if (req.url === '/decide')
        return res.end(
          JSON.stringify(await host.decide(p, body.id, body.confirm)),
        );
      throw Error();
    } catch {
      res.writeHead(403);
      res.end('{}');
    }
  });
  await new Promise<void>((done, fail) =>
    server.once('error', fail).listen(port, local, done),
  );
  servers.push(server);
  writeFileSync(file, JSON.stringify(entries));
  return {
    row,
    claims,
    signing,
    grants,
    p,
    host,
    list,
    origin,
    agentId,
    code,
    expire: () => {
      expired = true;
    },
    token: () => issueEmbedToken(claims, signing),
  };
}
const agenda = await host(
  'agenda',
  43101,
  'tarefas',
  'eventos',
  'Revisar pauta',
  'Na Agenda, use Tarefas para criar lembretes e Eventos para consultar compromissos.',
);
const crm = await host(
  'crm',
  43102,
  'clientes',
  'oportunidades',
  'Empresa Sintética',
  'No CRM, use Clientes para cadastrar empresas e Oportunidades para acompanhar vendas.',
);
const realHost = process.argv.includes('--agendalec')
  ? await import('./agendalec.mts')
  : undefined;
const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
  .overrideProvider(CoreLifecycleService)
  .useValue({})
  .overrideProvider(MessageProcessingService)
  .useFactory({
    inject: [
      HostContextService,
      HostToolCatalogService,
      HostToolExecutionService,
    ],
    factory: (ctx, catalog, execution) =>
      new MessageProcessingService(
        ctx,
        {
          orchestrator:
            realHost?.planner ??
            ({
              async processar(
                input: Parameters<IAOrchestrator['processar']>[0],
              ) {
                if (input.pendingToolCall)
                  return {
                    toolInterpretations: [
                      {
                        toolCallId: input.pendingToolCall.id,
                        status: input.toolResults![0].success
                          ? 'success'
                          : 'error',
                      },
                    ],
                  };
                const [name, ...args] = input.message.message
                  .trim()
                  .split(/\s+/);
                if (!input.availableTools?.some((t) => t.name === name)) {
                  const docs = await searchSimilarChunksByEmbedding({
                    publications: input.knowledgeRequest!.publications,
                    embedding,
                  });
                  assert.equal(docs.length, 1);
                  return { knowledgeContext: docs[0].content };
                }
                return {
                  toolCall: {
                    id: input.message.message_id,
                    tool_name: name,
                    arguments: args.length ? { label: args.join(' ') } : {},
                    context: { conversation_id: input.conversationId },
                  },
                };
              },
            } as IAOrchestrator),
          aiProvider: {
            name: 'synthetic',
            describe: () => 'demo',
            async respond({ context, onDelta }) {
              const tool = context.tool_results?.[0];
              const response = tool
                ? tool.success
                  ? JSON.stringify(tool.output)
                  : 'Operação recusada.'
                : context.host_context?.current_page +
                  ' · ' +
                  context.knowledge_context;
              await onDelta?.(response);
              return { response, suggestions: [] };
            },
          },
        },
        catalog,
        execution,
      ),
  })
  .compile();
const app = moduleRef.createNestApplication<NestExpressApplication>(
  tls ? { httpsOptions: tls } : {},
);
if (widget) {
  app.use(
    (
      req: import('express').Request,
      res: import('express').Response,
      next: () => void,
    ) => {
      const host = [agenda, crm].find(
        (h) =>
          h.agentId === req.query.agentId &&
          h.claims.system === req.query.system,
      );
      res.setHeader(
        'Content-Security-Policy',
        `frame-ancestors ${host?.origin ?? "'none'"}`,
      );
      next();
    },
  );
}
if (widget)
  app.use(
    '/instalar',
    (_req: import('express').Request, res: import('express').Response) =>
      res
        .type('html')
        .send(
          readFileSync(
            '../chat-omnia/node_modules/.cache/omnia-demo/index.html',
          ),
        ),
  );
app.useStaticAssets(resolve('../chat-omnia/node_modules/.cache/omnia-demo'));
await app.listen(43100, local);
async function stop() {
  await app.close();
  await closeDatabase();
  await closeDb();
  await pool.end();
  for (const server of servers) server.close();
  rmSync(file);
  rmSync(dir, { recursive: true });
}
function client(h: typeof agenda) {
  return createRestChatDataSource({
    baseUrl: core,
    fetcher: (url, init) => {
      const headers = new Headers(init?.headers);
      headers.set('X-Omnia-Tenant-Token', h.token());
      return fetch(url, { ...init, headers });
    },
  });
}
const message = (message: string) => ({
  request_id: randomUUID(),
  message_id: randomUUID(),
  message,
  origin: 'frontend',
});
async function check() {
  if (widget) {
    const scope = (agentId: string) => ({
      'X-Omnia-Agent-Id': agentId,
      'X-Omnia-System': agenda.claims.system,
      'X-Omnia-Parent-Origin': agenda.origin,
    });
    const agentToken = (agentId: string) =>
      issueEmbedToken({ ...agenda.claims, agentId }, agenda.signing);
    const session = async (agentId: string, signed?: string) =>
      (
        await fetch(core + '/api/widget/session', {
          headers: {
            ...scope(agentId),
            ...(signed ? { 'X-Omnia-Tenant-Token': signed } : {}),
          },
        })
      ).status;
    const token = agentToken(agenda.agentId);
    assert.equal(await session(agenda.agentId), 401);
    assert.equal(await session(agenda.agentId, agenda.token()), 401);
    assert.equal(await session(agenda.agentId, token), 200);
    assert.equal(await session(agenda.agentId, token), 401);
    assert.equal(await session(crm.agentId, agentToken(agenda.agentId)), 401);
    assert.equal(await session(crm.agentId, agentToken(crm.agentId)), 401);
    const inspect = async (id: string, token: string) =>
      (
        await fetch(core + '/api/widget/installation', {
          headers: { ...scope(id), 'X-Omnia-Tenant-Token': token },
        })
      ).status;
    const installer = (agentId: string) =>
      issueEmbedToken(
        { ...agenda.claims, agentId, purpose: 'widget-installation' },
        agenda.signing,
      );
    assert.equal(await inspect(crm.agentId, installer(crm.agentId)), 401);
    const absent = randomUUID();
    assert.equal(await inspect(absent, installer(absent)), 401);
    assert.equal(await inspect(agenda.agentId, installer(agenda.agentId)), 200);
    assert.equal(
      await inspect(agenda.agentId, agentToken(agenda.agentId)),
      403,
    );
    assert.equal(await session(agenda.agentId, installer(agenda.agentId)), 401);
    const cookie = (await fetch(agenda.origin)).headers
      .get('set-cookie')!
      .split(';')[0];
    const other = (await fetch(agenda.origin + '/instalar')).headers
      .get('set-cookie')!
      .split(';')[0];
    assert.notEqual(cookie, other);
    const checkSession = async (value: string) =>
      (
        await fetch(
          agenda.origin + '/api/omnia/widget-token/' + agenda.agentId,
          {
            method: 'POST',
            headers: {
              cookie: value,
              Origin: agenda.origin,
              'Content-Type': 'application/json',
            },
            body: '{}',
          },
        )
      ).status;
    assert.equal(await checkSession(cookie), 200);
    assert.equal(await checkSession(other), 200);
    assert.equal(await checkSession(''), 403);
    assert.equal(await checkSession(cookie + 'invalid'), 403);
    const refused = await fetch(
      agenda.origin + '/api/omnia/widget-token/' + agenda.agentId,
      {
        method: 'POST',
        headers: {
          cookie,
          Origin: crm.origin,
          'Content-Type': 'application/json',
        },
        body: '{}',
      },
    );
    assert.equal(refused.status, 403);
    console.log('PASS widget authentication, scope, agent, replay and origin');
  }
  const headers = { 'X-Omnia-Tenant-Token': agenda.token() };
  const replay = await Promise.all(
    [1, 2].map(() => fetch(core + '/api/conversations/current', { headers })),
  );
  assert.deepEqual(replay.map((r) => r.status).sort(), [200, 401]);
  const a = client(agenda),
    b = client(crm);
  const [x, y] = await Promise.all([
    a.sendMessage(message('list_tarefas')),
    b.sendMessageStreaming(message('list_clientes'), () => {}),
  ]);
  assert.match(x.ai_response, /Revisar pauta/);
  assert.match(y.ai_response, /Empresa Sintética/);
  assert.notEqual(x.conversation_id, y.conversation_id);
  assert.doesNotMatch(
    JSON.stringify(await b.getCurrentConversation()),
    /Revisar pauta/,
  );
  assert.match((await a.sendMessage(message('ajuda'))).ai_response, /Agenda/);
  assert.match((await b.sendMessage(message('ajuda'))).ai_response, /CRM/);
  assert.match(
    (await a.sendMessage(message('create_tarefas'))).ai_response,
    /recusada/,
  );
  assert.match(
    (await a.sendMessage(message('create_tarefas Reunião'))).ai_response,
    /aguarda/,
  );
  assert.equal((await agenda.list()).length, 1);
  const [item] = await actions.pending(agenda.p);
  assert.equal((await actions.pending(crm.p)).length, 0);
  await assert.rejects(crm.host.decide(crm.p, item.id, true));
  const grant = agenda.grants.pop();
  await assert.rejects(agenda.host.decide(agenda.p, item.id, true));
  agenda.grants.push(grant!);
  const confirm = () => agenda.host.decide(agenda.p, item.id, true);
  assert.deepEqual(...(await Promise.all([confirm(), confirm()])));
  assert.equal((await agenda.list()).length, 2);
  await a.sendMessage(message('create_tarefas Expired'));
  const [expired] = await actions.pending(agenda.p);
  await pool.query(
    "UPDATE omnia_actions SET expires_at=now()-interval '1 second' WHERE id=$1",
    [expired.id],
  );
  await assert.rejects(agenda.host.decide(agenda.p, expired.id, true));
  await b.sendMessage(message('create_clientes Aurora'));
  const [other] = await actions.pending(crm.p);
  await crm.host.decide(crm.p, other.id, false);
  await crm.host.decide(crm.p, other.id, true);
  assert.equal((await crm.list()).length, 1);

  if (process.env.OMNIA_TEST_PLAYWRIGHT) {
    const { chromium, firefox } = await import(
      process.env.OMNIA_TEST_PLAYWRIGHT
    );
    const useFirefox = process.env.OMNIA_TEST_BROWSER === 'firefox';
    const browser = useFirefox
      ? await firefox.launch({
          firefoxUserPrefs: { 'network.cookie.cookieBehavior': 1 },
        })
      : await chromium.launch({
          executablePath: process.env.OMNIA_CHROMIUM,
          headless: true,
        });
    try {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        ignoreHTTPSErrors: widget,
      });
      page.setDefaultTimeout(8000);
      const failures: unknown[] = [];
      page.on('pageerror', (error: Error) => failures.push(error.message));
      page.on('response', (r: BrowserResponse) => {
        if (r.url().includes('/api/') || r.url().endsWith('/token'))
          console.log(
            'HTTP',
            r.request().method(),
            new URL(r.url()).pathname,
            r.status(),
          );
        if (
          r.status() >= 400 &&
          r.url().includes('/api/') &&
          !(widget && r.status() === 403 && r.url().includes('widget-token'))
        )
          failures.push([r.request().method(), r.status()]);
      });
      if (widget && !useFirefox) {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.setCookieControls', {
          enableThirdPartyCookieRestriction: true,
          disableThirdPartyCookieMetadata: true,
          disableThirdPartyCookieHeuristics: true,
        });
        await page
          .context()
          .grantPermissions(['clipboard-read', 'clipboard-write']);
        await page.goto(agenda.origin);
        const blocked = page.waitForEvent('console', {
          predicate: (msg: { text(): string }) =>
            msg.text().includes('frame-ancestors'),
          timeout: 8000,
        });
        await page.evaluate(
          (src: string) => {
            const frame = document.createElement('iframe');
            frame.src = src;
            document.body.append(frame);
          },
          core + '/?embed=1&system=crm&agentId=' + crm.agentId,
        );
        await blocked;
        await page.goto(crm.origin + '/instalar');
        await page.waitForLoadState('networkidle');
        const generator = page.frameLocator('iframe');
        assert.equal(
          await generator.getByLabel('Código de instalação').inputValue(),
          crm.code,
        );
        await generator.getByRole('button', { name: 'Copiar código' }).click();
        await generator.getByText('Código copiado.').waitFor();
        assert.equal(
          (
            await page.evaluate(() => navigator.clipboard.readText())
          ).replaceAll('\r', ''),
          crm.code,
        );
        await generator
          .getByLabel('Tema', { exact: true })
          .selectOption('dark');
        assert.match(
          await generator.getByLabel('Código de instalação').inputValue(),
          /data-theme="dark"/,
        );
        for (const width of [320, 375, 768, 1024, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          assert.ok(
            await generator
              .locator('body')
              .evaluate(
                (body: HTMLElement) => body.scrollWidth <= body.clientWidth,
              ),
            'overflow ' + width,
          );
        }
        console.log('PASS generator + generated snippet + responsive layout');
      }
      await page.goto(crm.origin);
      const history = page.waitForResponse((r: BrowserResponse) =>
        r.url().endsWith('/api/conversations/current'),
      );
      await page.getByText('Abrir assistente').click();
      await (await history).finished();
      const frame = page
        .frames()
        .find((f: { url(): string }) => f.url().startsWith(core));
      const input = frame.locator('textarea').first();
      await frame.waitForLoadState('networkidle');
      const waitForCleanup = () =>
        page.waitForResponse(
          (r: BrowserResponse) =>
            r.request().method() === 'DELETE' &&
            r.url().includes('/api/chat/stream/') &&
            r.status() === 200,
        );
      const firstClosed = waitForCleanup();
      await input.fill('create_clientes Boreal');
      await frame.locator('form button[aria-disabled=false]').click();
      await page.getByText('Confirmar', { exact: true }).click();
      await page.locator('li').getByText('Boreal').waitFor();
      await frame
        .locator('body')
        .filter({ hasText: /Boreal[\s\S]*aguarda/ })
        .waitFor({ state: 'attached' });
      await firstClosed;
      await page.getByText('Ver oportunidades').click();
      const secondClosed = waitForCleanup();
      await input.fill('ajuda');
      await frame.locator('form button[aria-disabled=false]').click();
      await frame
        .locator('body')
        .filter({ hasText: /oportunidades . No CRM/ })
        .waitFor({ state: 'attached' });
      await secondClosed;
      if (widget) {
        const diagnostics = await page.evaluate(() =>
          window.Omnia.diagnostics(),
        );
        console.log('Widget', diagnostics);
        for (const key of [
          'agent',
          'iframe',
          'api',
          'token',
          'sse',
          'css',
          'rest',
        ])
          assert.equal(diagnostics[key], 'ok');
        await page.evaluate(() => window.Omnia.close());
        for (const width of [320, 375, 768, 1024, 1440]) {
          await page.setViewportSize({ width, height: 800 });
          await page.evaluate(() => window.Omnia.open());
          await page
            .frameLocator('#omnia-embed-frame')
            .locator('textarea')
            .first()
            .waitFor();
          const rect = await page.locator('#omnia-embed-frame').boundingBox();
          assert.ok(
            rect &&
              rect.width <= width &&
              rect.x >= 0 &&
              rect.x + rect.width <= width,
          );
          await page.evaluate(() => window.Omnia.close());
        }
        console.log('PASS mobile and desktop widget layout');
        await page.setViewportSize({ width: 375, height: 800 });
        await page.route(
          '**/api/widget/session',
          (route: { abort(): Promise<void> }) => route.abort(),
        );
        await page.evaluate(() => window.Omnia.open());
        await page
          .frameLocator('#omnia-embed-frame')
          .getByRole('alert')
          .waitFor();
        await page.waitForFunction(
          () => window.Omnia.diagnostics().api === 'error',
        );
        await page.unroute('**/api/widget/session');
        await page.evaluate(() => window.Omnia.close());
        crm.expire();
        await page.evaluate(() => window.Omnia.open());
        await page
          .frameLocator('#omnia-embed-frame')
          .getByRole('alert')
          .waitFor();
        assert.equal(
          await page.evaluate(() => window.Omnia.diagnostics().token),
          'error',
        );
      }
      await page.evaluate(() => window.Omnia.destroy());
      assert.equal(await page.locator('iframe').count(), 0);
      assert.deepEqual(failures, []);
      console.log('PASS browser embed + SSE + confirmation + refresh');
    } finally {
      await browser.close();
    }
  }
  const differentUser = client({
    ...agenda,
    token: () =>
      issueEmbedToken({ ...agenda.claims, subject: 'second' }, agenda.signing),
  });
  const privateHistory = await differentUser.getCurrentConversation();
  assert.equal(privateHistory.messages.length, 0);
  assert.notEqual(privateHistory.id, x.conversation_id);
  const third = await host(
    'escola',
    43103,
    'aulas',
    'turmas',
    'Física',
    'Guia da escola',
  );
  assert.match(
    (await client(third).sendMessage(message('list_aulas'))).ai_response,
    /Física/,
  );
  assert.equal(
    verifyEmbedToken(
      issueEmbedToken({ ...agenda.claims, system: 'crm' }, agenda.signing),
    ),
    undefined,
  );
  assert.equal(
    verifyEmbedToken(
      issueEmbedToken({ ...agenda.claims, tenant: 'beta' }, agenda.signing),
    ),
    undefined,
  );
  // Use a fresh subject so earlier calls in this minute do not consume its quota.
  const limitedToken = () =>
    issueEmbedToken({ ...agenda.claims, subject: 'quota' }, agenda.signing);
  Object.assign(agenda.row, {
    requestsPerMinute: { system: 1200, tenant: 600, user: 1 },
  });
  writeFileSync(file, JSON.stringify(entries));
  const limited = await Promise.all(
    Array.from({ length: 4 }, () =>
      fetch(core + '/api/conversations/current', {
        headers: { 'X-Omnia-Tenant-Token': limitedToken() },
      }),
    ),
  );
  assert.ok(
    limited.some((r) => r.status === 200) &&
      limited.filter((r) => r.status === 429).length >= 2,
  );
  for (const response of limited.filter((r) => r.status === 429))
    assert.equal(response.headers.get('retry-after'), '60');
  agenda.row.active = false;
  writeFileSync(file, JSON.stringify(entries));
  await assert.rejects(a.getCurrentConversation());
  await checkRetention(dir);
  console.log(
    'PASS registry demo · REST, SSE, isolation, permissions, confirmation, concurrency, cancellation, onboarding, suspension',
  );
}
if (process.argv.includes('--check')) {
  try {
    if (realHost) {
      await realHost.checkAgenda(core, async (row) => {
        await publish(String(row.knowledge), 'Guia local de homologação.');
        entries.push(row);
        writeFileSync(file, JSON.stringify(entries));
      });
    } else await check();
  } finally {
    await stop();
  }
} else {
  console.log('Agenda', agenda.origin, 'CRM', crm.origin);
  process.once('SIGINT', () => void stop());
}
