import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { INestApplication } from '@nestjs/common';
import {
  MiddlewareConsumer,
  Module,
  NestModule,
  type Provider,
} from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { assertDisposableKnowledgeDatabase } from '../../../../packages/knowledge/test-utils/isolation.js';
import { initializeGlobalGuidance } from '../../../../packages/knowledge/canonical/initialize.js';
import { closeDb } from '../../../../packages/knowledge/src/db/index.js';
import { DEFAULT_AGENT_CONFIG } from '../../../../packages/sdk/src/agent-config.js';
import { issueEmbedToken } from '../../../../packages/sdk/src/server/token.js';
import { ApiExceptionFilter } from '../../../src/common/filters/api-exception.filter.js';
import { AgentConfigController } from '../../../src/controllers/agent-config.controller.js';
import { WidgetController } from '../../../src/controllers/widget.controller.js';
import { closeDatabase, getPool } from '../../../src/db/client.js';
import { IdentityMiddleware } from '../../../src/middleware/identity.js';
import { AgentConfigService } from '../../../src/services/knowledge/agent-config.js';

const testProviders: Provider[] = [
  AgentConfigService,
  IdentityMiddleware,
  { provide: APP_FILTER, useClass: ApiExceptionFilter },
];

@Module({
  controllers: [AgentConfigController, WidgetController],
  providers: testProviders,
})
class AgentConfigTestModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(IdentityMiddleware).forRoutes('*');
  }
}

async function createConfigTestApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AgentConfigTestModule],
  }).compile();
  const app = moduleRef.createNestApplication();
  await app.init();
  return app;
}

const enabled =
  process.env.KNOWLEDGE_TEST_DATABASE === '1' &&
  Boolean(process.env.KNOWLEDGE_TEST_DATABASE_NONCE);

const vector = [1, ...Array<number>(2047).fill(0)];

const comercialConfig = {
  name: 'Assistente Comercial',
  description: 'Apoia o time em propostas e planos.',
  welcomeMessage: 'Olá, quer falar sobre planos?',
  widgetTitle: 'Comercial',
  theme: 'dark',
  customInstructions: 'Use apenas o catálogo comercial.',
  scope: 'Dúvidas comerciais e propostas.',
  boundaries: 'Não prometa descontos fora da tabela.',
  insufficientEvidenceMessage:
    'Não encontrei essa informação comercial na base. Fale com o time comercial.',
} as const;

const suporteConfig = {
  name: 'Suporte Técnico',
  description: 'Ajuda com incidentes técnicos.',
  welcomeMessage: 'Olá, descreva o problema técnico.',
  widgetTitle: 'Suporte',
  theme: 'light',
  customInstructions: 'Siga o roteiro de diagnóstico técnico.',
  scope: 'Incidentes e configuração técnica.',
  boundaries: 'Não reinicie sistemas sem confirmação.',
  insufficientEvidenceMessage:
    'Não encontrei essa informação técnica na base. Abra um chamado técnico.',
} as const;

test(
  'configuração de agente persiste, isola tenant/host e expõe somente allowlist pública',
  {
    skip: !enabled,
    timeout: 60000,
  },
  async () => {
    await assertDisposableKnowledgeDatabase();
    const previousEnv = { ...process.env };
    const previousFetch = globalThis.fetch;
    const directory = await mkdtemp(join(tmpdir(), 'omnia-agent-config-'));
    let app: INestApplication | undefined;

    try {
      const pool = getPool();
      const origin = 'https://host.test';
      const agentA = randomUUID();
      const agentB = randomUUID();
      const agentBA = randomUUID();
      const agentBb = randomUUID();
      const agentOtherTenant = randomUUID();
      const agentConstraint = randomUUID();

      async function createHost(
        hostId: string,
        tenantId: string,
        name: string,
      ) {
        const base = await pool.query<{ id: string }>(
          `insert into knowledge_bases(name,scope,host_id)
           values($1,'host',$2) returning id`,
          [name, hostId],
        );
        await pool.query(
          `insert into knowledge_hosts(host_id,tenant_id,name,base_id)
           values($1,$2,$3,$4)`,
          [hostId, tenantId, name, base.rows[0]!.id],
        );
      }

      async function createAgent(
        id: string,
        hostId: string,
        name: string,
      ) {
        await pool.query(
          'insert into knowledge_agents(id,host_id,name) values($1,$2,$3)',
          [id, hostId, name],
        );
      }

      // Tenant A possui dois hosts e dois agentes no host principal; tenant B
      // possui outro host/agente com o mesmo nome comercial de suporte.
      await createHost('host_a', 'a', 'Portal A');
      await createHost('host_a_admin', 'a', 'Admin A');
      await createHost('host_b', 'b', 'Portal B');
      await createAgent(agentA, 'host_a', 'Agente A');
      await createAgent(agentB, 'host_a', 'Suporte Técnico');
      await createAgent(agentBA, 'host_a_admin', 'Assistente Administrativo');
      await createAgent(agentBb, 'host_b', 'Suporte Técnico');
      await createAgent(agentOtherTenant, 'host_b', 'Outro Agente');
      await createAgent(agentConstraint, 'host_a', 'Agente Restrição');

      const secretA = randomUUID();
      const secretB = randomUUID();
      const registryFile = join(directory, 'registry.json');
      await writeFile(
        registryFile,
        JSON.stringify([
          {
            id: 'portal',
            name: 'Portal A',
            active: true,
            system: 'portal',
            tenant: 'a',
            knowledge: 'host_a',
            origins: [origin],
            baseUrl: origin,
            apiKey: 'OMNIA_SECRET_A_API',
            keys: [{ kid: 'ka', secret: 'OMNIA_SECRET_A_SIGN' }],
            tools: [],
            maxTools: 1,
            version: '1.0.0',
            widgetAgents: [
              { id: agentA, name: 'Agente A', active: true },
              { id: agentB, name: 'Suporte Técnico', active: true },
              { id: agentBA, name: 'Assistente Administrativo', active: true },
              { id: agentConstraint, name: 'Agente Restrição', active: true },
            ],
          },
          {
            id: 'outro',
            name: 'Portal B',
            active: true,
            system: 'outro',
            tenant: 'b',
            knowledge: 'host_b',
            origins: [origin],
            baseUrl: origin,
            apiKey: 'OMNIA_SECRET_B_API',
            keys: [{ kid: 'kb', secret: 'OMNIA_SECRET_B_SIGN' }],
            tools: [],
            maxTools: 1,
            version: '1.0.0',
            widgetAgents: [
              { id: agentBb, name: 'Suporte Técnico', active: true },
            ],
          },
        ]),
      );

      Object.assign(process.env, {
        HOST_ADAPTER: 'registry',
        HOST_CONTEXT_ENABLED: '1',
        KNOWLEDGE_HOST_DEPLOYMENT_MODE: 'shared',
        OMNIA_REGISTRY_FILE: registryFile,
        OMNIA_SECRET_A_API: randomUUID(),
        OMNIA_SECRET_A_SIGN: secretA,
        OMNIA_SECRET_B_API: randomUUID(),
        OMNIA_SECRET_B_SIGN: secretB,
        AI_PROVIDER: 'echo',
        NVIDIA_API_KEY: 'synthetic',
        NVIDIA_EMBEDDING_MODEL: 'synthetic',
        EMBEDDING_PROTECTION_HMAC_KEY: randomUUID(),
        EMBEDDING_EXTERNAL_SEND_DEFAULT_ACTION: 'allow',
        KNOWLEDGE_MEMBERS: JSON.stringify([
          {
            integration: 'portal',
            tenant: 'a',
            host: 'host_a',
            subject: 'alice',
            role: 'admin',
          },
          {
            integration: 'portal',
            tenant: 'a',
            host: 'host_a',
            subject: 'bob',
            role: 'viewer',
          },
          {
            integration: 'portal',
            tenant: 'a',
            host: 'host_a',
            subject: 'carol',
            role: 'editor',
          },
          {
            integration: 'portal',
            tenant: 'a',
            host: 'host_a_admin',
            subject: 'admin2',
            role: 'admin',
          },
          {
            integration: 'outro',
            tenant: 'b',
            host: 'host_b',
            subject: 'dave',
            role: 'admin',
          },
        ]),
      });

      globalThis.fetch = async () =>
        Response.json({ data: [{ embedding: vector }] });
      await initializeGlobalGuidance();
      globalThis.fetch = previousFetch;

      app = await createConfigTestApp();
      const api = request(app.getHttpServer());

      const token = (
        subject: string,
        options: {
          tenant?: string;
          system?: string;
          kid?: string;
          agentId?: string;
          purpose?: 'widget-installation';
        } = {},
      ) => {
        const tenant = options.tenant ?? 'a';
        const system = options.system ?? (tenant === 'b' ? 'outro' : 'portal');
        const kid = options.kid ?? (tenant === 'b' ? 'kb' : 'ka');
        return issueEmbedToken(
          {
            system,
            tenant,
            subject,
            session: 'session-' + randomUUID(),
            origin,
            kid,
            ...(options.agentId ? { agentId: options.agentId } : {}),
            ...(options.purpose ? { purpose: options.purpose } : {}),
          },
          tenant === 'b' ? secretB : secretA,
        );
      };

      const admin = (
        subject: string,
        options: Parameters<typeof token>[1] = {},
      ) => ({
        'X-Omnia-Tenant-Token': token(subject, options),
      });

      const widgetHeaders = (
        subject: string,
        agentId: string,
        options: Parameters<typeof token>[1] = {},
      ) => ({
        ...admin(subject, { ...options, agentId }),
        'X-Omnia-Agent-Id': agentId,
        'X-Omnia-Parent-Origin': origin,
        'X-Omnia-System':
          options.system ?? ((options.tenant ?? 'a') === 'b' ? 'outro' : 'portal'),
      });

      const configPath = (id: string) => `/api/knowledge/agents/${id}/config`;

      // Autenticação e autorização antes de qualquer escrita.
      await api.get(configPath(agentA)).expect(401);
      await api
        .put(configPath(agentA))
        .send(comercialConfig)
        .expect(401);
      await api
        .put(configPath(agentA))
        .set(admin('bob'))
        .send(comercialConfig)
        .expect(403);
      await api.get(configPath('not-a-uuid')).set(admin('alice')).expect(400);
      await api
        .get(configPath(randomUUID()))
        .set(admin('alice'))
        .expect(404);
      await api.get(configPath(agentBb)).set(admin('alice')).expect(404);
      await api
        .get(configPath(agentBb))
        .set(admin('dave', { tenant: 'b', system: 'outro', kid: 'kb' }))
        .expect(200)
        .then((res) => {
          assert.equal(res.body.data.name, 'Suporte Técnico');
        });
      await api
        .get(configPath(agentA))
        .set({ ...admin('alice'), 'X-Knowledge-Host': 'host_b' })
        .expect(404);
      await api
        .put(configPath(agentBb))
        .set(admin('alice'))
        .send(comercialConfig)
        .expect(404);

      // Padrões compatíveis antes de existir configuração persistida.
      const defaults = await api
        .get(configPath(agentA))
        .set(admin('bob'))
        .expect(200);
      assert.equal(defaults.body.success, true);
      assert.equal(defaults.headers['cache-control'], 'no-store');
      assert.deepEqual(defaults.body.data, {
        agentId: agentA,
        hostId: 'host_a',
        ...DEFAULT_AGENT_CONFIG,
        name: 'Agente A',
        version: 0,
        updatedAt: null,
      });

      // Validação rejeita protegidos, desconhecidos, campos vazios e limites.
      const invalidInputs = [
        { ...comercialConfig, model: 'outro-modelo' },
        { ...comercialConfig, apiKey: 'segredo' },
        { ...comercialConfig, humanHandoff: true },
        { ...comercialConfig, systemPrompt: 'override' },
        { ...comercialConfig, name: '   ' },
        { ...comercialConfig, name: 'x'.repeat(81) },
        { ...comercialConfig, theme: 'sepia' },
        { ...comercialConfig, customInstructions: 'x'.repeat(4001) },
        { ...comercialConfig, boundaries: 'linha\u0000controle' },
      ];
      for (const invalid of invalidInputs) {
        await api
          .put(configPath(agentA))
          .set(admin('carol'))
          .send(invalid)
          .expect(400);
      }
      const afterInvalid = await api
        .get(configPath(agentA))
        .set(admin('alice'))
        .expect(200);
      assert.equal(afterInvalid.body.data.version, 0);
      assert.equal(afterInvalid.body.data.name, 'Agente A');

      const countBefore = await pool.query<{ count: string }>(
        'select count(*)::text as count from knowledge_agent_configs where agent_id=$1',
        [agentA],
      );
      assert.equal(countBefore.rows[0]?.count, '0');

      // Editor salva; versão 1, trim, sincronização do nome do agente e auditoria.
      const created = await api
        .put(configPath(agentA))
        .set(admin('carol'))
        .send({
          ...comercialConfig,
          name: '  Assistente Comercial  ',
        })
        .expect(200);
      assert.equal(created.body.success, true);
      assert.equal(created.headers['cache-control'], 'no-store');
      assert.equal(created.body.data.agentId, agentA);
      assert.equal(created.body.data.hostId, 'host_a');
      assert.equal(created.body.data.name, 'Assistente Comercial');
      assert.equal(created.body.data.version, 1);
      assert.ok(created.body.data.updatedAt);
      for (const [key, value] of Object.entries(comercialConfig)) {
        if (key === 'name') continue;
        assert.equal(created.body.data[key], value, key);
      }
      const agentName = await pool.query<{ name: string }>(
        'select name from knowledge_agents where id=$1',
        [agentA],
      );
      assert.equal(agentName.rows[0]?.name, 'Assistente Comercial');

      // Conflito de nome no mesmo host não altera a configuração persistida.
      await api
        .put(configPath(agentA))
        .set(admin('alice'))
        .send({ ...comercialConfig, name: 'Suporte Técnico' })
        .expect(409);
      const stillVersion1 = await api
        .get(configPath(agentA))
        .set(admin('alice'))
        .expect(200);
      assert.equal(stillVersion1.body.data.version, 1);
      assert.equal(
        stillVersion1.body.data.name,
        'Assistente Comercial',
      );

      // Mesmo nome em outro tenant/host é permitido.
      const suporte = await api
        .put(configPath(agentBb))
        .set(admin('dave', { tenant: 'b', system: 'outro', kid: 'kb' }))
        .send(suporteConfig)
        .expect(200);
      assert.equal(suporte.body.data.version, 1);
      assert.equal(suporte.body.data.hostId, 'host_b');

      // Segunda gravação incrementa versão sem duplicar linha e registra auditoria.
      const updated = await api
        .put(configPath(agentA))
        .set(admin('alice'))
        .send({ ...comercialConfig, theme: 'auto' })
        .expect(200);
      assert.equal(updated.body.data.version, 2);
      assert.equal(updated.body.data.theme, 'auto');
      const rowCount = await pool.query<{ count: string }>(
        'select count(*)::text as count from knowledge_agent_configs where agent_id=$1',
        [agentA],
      );
      assert.equal(rowCount.rows[0]?.count, '1');
      const auditRows = await pool.query<{
        actor: string;
        tenant_id: string;
        host_id: string;
        action: string;
        resource: string | null;
      }>(
        `select actor,tenant_id,host_id,action,resource
         from knowledge_actions
         where resource=$1 order by action`,
        [agentA],
      );
      assert.equal(auditRows.rows.length, 2);
      assert.equal(auditRows.rows[0]?.tenant_id, 'a');
      assert.equal(auditRows.rows[1]?.tenant_id, 'a');
      assert.equal(auditRows.rows[0]?.host_id, 'host_a');
      assert.equal(auditRows.rows[1]?.host_id, 'host_a');
      assert.equal(auditRows.rows[0]?.action, 'agent_config.update:v1');
      assert.equal(auditRows.rows[1]?.action, 'agent_config.update:v2');
      assert.equal(auditRows.rows[0]?.resource, agentA);
      assert.equal(auditRows.rows[1]?.resource, agentA);
      assert.match(auditRows.rows[0]?.actor ?? '', /^registry:[A-Za-z0-9_-]+$/);
      assert.match(auditRows.rows[1]?.actor ?? '', /^registry:[A-Za-z0-9_-]+$/);
      assert.notEqual(auditRows.rows[0]?.actor, auditRows.rows[1]?.actor);

      // Agente B no mesmo tenant/host tem configuração própria.
      const suporteA = await api
        .put(configPath(agentB))
        .set(admin('alice'))
        .send(suporteConfig)
        .expect(200);
      assert.equal(suporteA.body.data.version, 1);
      assert.equal(suporteA.body.data.name, 'Suporte Técnico');

      // Restrições de integridade no banco: um-para-um, FKs compostas e checks.
      const base = {
        agentId: agentConstraint,
        tenantId: 'a',
        hostId: 'host_a',
        name: 'Agente Restrição',
        description: '',
        welcomeMessage: 'Olá',
        widgetTitle: 'Widget',
        theme: 'auto',
        customInstructions: '',
        scope: '',
        boundaries: '',
        insufficientEvidenceMessage: 'Sem evidência',
      };
      const insertConfig = async (
        row: Record<string, unknown>,
      ): Promise<void> => {
        await pool.query(
          `insert into knowledge_agent_configs(
             agent_id,tenant_id,host_id,name,description,welcome_message,
             widget_title,theme,custom_instructions,scope,boundaries,
             insufficient_evidence_message
           ) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [
            row.agentId,
            row.tenantId,
            row.hostId,
            row.name,
            row.description,
            row.welcomeMessage,
            row.widgetTitle,
            row.theme,
            row.customInstructions,
            row.scope,
            row.boundaries,
            row.insufficientEvidenceMessage,
          ],
        );
      };
      await assert.rejects(insertConfig({ ...base, tenantId: 'b' }));
      await assert.rejects(insertConfig({ ...base, hostId: 'host_b' }));
      await assert.rejects(insertConfig({ ...base, agentId: agentOtherTenant }));
      await assert.rejects(insertConfig({ ...base, theme: 'sepia' }));
      await assert.rejects(insertConfig({ ...base, name: '   ' }));
      await assert.rejects(insertConfig({ ...base, agentId: agentA }));

      // Serviço de runtime consulta sempre tenant+host exatos e ignora
      // identidade incompleta ou de outro tenant/host, sem vazar campos privados.
      const service = new AgentConfigService();
      const runtimeFor = (
        identity: Parameters<AgentConfigService['getRuntime']>[0],
      ) => service.getRuntime(identity);
      const widgetIdentity = (
        agentId: string,
        tenantId: string | undefined,
        knowledgeHostId: string | undefined,
        name = 'Agente',
      ) => ({
        userId: 'registry:user',
        tenantId,
        integrationId: 'portal',
        ...(knowledgeHostId ? { knowledgeHostId } : {}),
        widget: {
          agentId,
          origin,
          installation: false,
          name,
          active: true,
          hostName: 'Portal',
        },
      });
      assert.deepEqual(
        await runtimeFor(widgetIdentity(agentA, 'a', 'host_a')),
        { ...comercialConfig, theme: 'auto' },
      );
      assert.deepEqual(
        await runtimeFor(widgetIdentity(agentB, 'a', 'host_a')),
        suporteConfig,
      );
      assert.deepEqual(
        await runtimeFor(
          widgetIdentity(agentBb, 'b', 'host_b', 'Suporte Técnico'),
        ),
        suporteConfig,
      );
      const crossTenant = await runtimeFor(
        widgetIdentity(agentA, 'b', 'host_b', 'Assistente Comercial'),
      );
      assert.equal(crossTenant.name, 'Assistente Comercial');
      assert.equal(crossTenant.customInstructions, '');
      assert.equal(crossTenant.scope, '');
      assert.equal(crossTenant.boundaries, '');
      assert.equal(
        crossTenant.insufficientEvidenceMessage,
        DEFAULT_AGENT_CONFIG.insufficientEvidenceMessage,
      );
      const missingHost = await runtimeFor(
        widgetIdentity(agentA, 'a', undefined, 'Assistente Comercial'),
      );
      assert.equal(missingHost.customInstructions, '');
      const wrongAgentHost = await runtimeFor(
        widgetIdentity(agentBb, 'a', 'host_a', 'Suporte Técnico'),
      );
      assert.equal(wrongAgentHost.customInstructions, '');
      assert.equal(
        wrongAgentHost.insufficientEvidenceMessage,
        DEFAULT_AGENT_CONFIG.insufficientEvidenceMessage,
      );

      // Endpoint público do widget retorna somente a allowlist.
      const publicA = await api
        .get('/api/widget/session')
        .set(widgetHeaders('alice', agentA))
        .expect(200);
      assert.equal(publicA.headers['cache-control'], 'no-store');
      assert.deepEqual(publicA.body, {
        agentId: agentA,
        config: {
          name: 'Assistente Comercial',
          description: comercialConfig.description,
          welcomeMessage: comercialConfig.welcomeMessage,
          widgetTitle: comercialConfig.widgetTitle,
          theme: 'auto',
        },
      });
      assert.doesNotMatch(
        JSON.stringify(publicA.body),
        /customInstructions|scope|boundaries|insufficientEvidence|Use apenas|prometa|catálogo comercial/i,
      );

      const publicB = await api
        .get('/api/widget/session')
        .set(widgetHeaders('alice', agentB))
        .expect(200);
      assert.deepEqual(publicB.body.config, {
        name: 'Suporte Técnico',
        description: suporteConfig.description,
        welcomeMessage: suporteConfig.welcomeMessage,
        widgetTitle: suporteConfig.widgetTitle,
        theme: 'light',
      });
      assert.doesNotMatch(
        JSON.stringify(publicB.body),
        /Assistente Comercial|Comercial|catálogo comercial/i,
      );

      const publicCross = await api
        .get('/api/widget/session')
        .set(
          widgetHeaders('dave', agentBb, {
            tenant: 'b',
            system: 'outro',
            kid: 'kb',
          }),
        )
        .expect(200);
      assert.equal(publicCross.body.agentId, agentBb);
      assert.equal(publicCross.body.config.name, 'Suporte Técnico');
      assert.equal(publicCross.body.config.widgetTitle, 'Suporte');

      await api
        .get('/api/widget/session')
        .set(admin('alice'))
        .expect(401);
      await api
        .get('/api/widget/session')
        .set({
          ...widgetHeaders('alice', agentA),
          'X-Omnia-Agent-Id': agentB,
        })
        .expect(401);

      const installation = await api
        .get('/api/widget/installation')
        .set(
          widgetHeaders('alice', agentA, {
            purpose: 'widget-installation',
          }),
        )
        .expect(200);
      assert.equal(installation.body.id, agentA);
      assert.deepEqual(installation.body.config, publicA.body.config);
      assert.doesNotMatch(
        JSON.stringify(installation.body),
        /customInstructions|scope|boundaries|insufficientEvidence|Use apenas/i,
      );

      // A allowlist do serviço também se aplica a identidade cruzada/ausente.
      const publicService = await service.getPublic(
        widgetIdentity(agentBb, 'a', 'host_a', 'Suporte Técnico'),
      );
      assert.equal(publicService.name, 'Suporte Técnico');
      assert.equal(publicService.widgetTitle, DEFAULT_AGENT_CONFIG.widgetTitle);
      assert.equal(publicService.theme, 'auto');
      assert.equal(
        'customInstructions' in publicService,
        false,
      );
    } finally {
      globalThis.fetch = previousFetch;
      if (app) await app.close();
      await closeDb();
      await closeDatabase();
      process.env = previousEnv;
      await rm(directory, { recursive: true, force: true });
    }
  },
);
