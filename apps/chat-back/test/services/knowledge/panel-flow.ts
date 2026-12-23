import { exerciseDirect } from './direct-panel.js';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import request from 'supertest';
import { issueEmbedToken } from '../../../../packages/sdk/src/server/token.js';
import { verifyEmbedToken } from '../../../src/middleware/identity.js';
import { DEFAULT_CHAT_CONFIG } from '../../../src/models/chat-config.js';
import { MessageProcessingService } from '../../../src/services/message-processing/message-processing.service.js';
import type { HostContextService } from '../../../src/services/host/host-context.service.js';
import { createTestApp } from '../../helpers/nest-app.js';
import { textPdf, wordFile } from './fixtures.js';
import { nextJob } from '../../../src/services/knowledge/worker.js';

export async function exerciseApi(dir: string) {
  const origin = 'https://host.test',
    secret = randomUUID(),
    file = join(dir, 'registry.json');
  const claims = {
    origin,
    kid: 'k',
    subject: 'alice',
    session: 'sess',
    tenant: 'a',
    system: 'portal',
  };
  const token = (subject = 'alice') =>
    issueEmbedToken({ ...claims, subject }, secret);
  const betaSecret = randomUUID();
  const betaToken = () =>
    issueEmbedToken(
      {
        ...claims,
        tenant: 'b',
        system: 'beta',
        subject: 'beatriz',
        session: 'sess-b',
      },
      betaSecret,
    );
  await writeFile(
    file,
    JSON.stringify(
      ['portal', 'beta'].map((system, index) => ({
        id: system,
        name: index ? 'Empresa Piloto Beta' : 'Empresa Piloto Alpha',
        active: true,
        system,
        tenant: index ? 'b' : 'a',
        knowledge: index ? 'host_b' : 'host_a',
        origins: [origin],
        baseUrl: origin,
        apiKey: index ? 'OMNIA_SECRET_API_B' : 'OMNIA_SECRET_API',
        keys: [
          {
            kid: 'k',
            secret: index ? 'OMNIA_SECRET_SIGN_B' : 'OMNIA_SECRET_SIGN',
          },
        ],
        tools: [],
        // The synthetic API and browser flows share one user and run back to back.
        requestsPerMinute: { system: 1200, tenant: 600, user: 180 },
        maxTools: 1,
        version: '1.0.0',
      })),
    ),
  );
  Object.assign(process.env, {
    HOST_ADAPTER: 'registry',
    HOST_CONTEXT_ENABLED: '1',
    KNOWLEDGE_HOST_DEPLOYMENT_MODE: 'shared',
    OMNIA_REGISTRY_FILE: file,
    OMNIA_SECRET_SIGN: secret,
    OMNIA_SECRET_SIGN_B: betaSecret,
    OMNIA_SECRET_API_B: randomUUID(),
    OMNIA_SECRET_API: randomUUID(),
    KNOWLEDGE_MEMBERS: '',
    AI_PROVIDER: 'echo',
  });
  const app = await createTestApp();
  try {
    process.env.KNOWLEDGE_MEMBERS = JSON.stringify([
      ...['alice', 'bob'].map((subject, i) => ({
        subject,
        integration: 'portal',
        host: 'host_a',
        tenant: 'a',
        role: i ? 'viewer' : 'admin',
      })),
      {
        subject: 'beatriz',
        integration: 'beta',
        host: 'host_b',
        tenant: 'b',
        role: 'admin',
      },
    ]);
    const api = request(app.getHttpServer());
    const root = '/api/knowledge/documents',
      header = 'X-Omnia-Tenant-Token';
    const post = (path: string) => api.post(root + path).set(header, token());
    await api.post(root).expect(401);
    await api.post(root).set(header, token('bob')).expect(403);
    await api
      .get(root)
      .set(header, token())
      .set('X-Knowledge-Host', 'host_b')
      .expect(404);
    await api
      .get(root + '/account')
      .set(header, token())
      .expect(200);
    await post('/hosts')
      .set('X-Knowledge-Actor', 'outra-conta')
      .send({ name: 'Negado' })
      .expect(401);
    const created = await post('/hosts')
      .send({ name: 'Sistema Alpha' })
      .expect(201);
    const hostId = created.body.data.id;
    const agent = await post('/agents')
      .set('X-Knowledge-Host', hostId)
      .send({ name: 'Assistente Alpha' })
      .expect(201);
    const betaCreated = await api
      .post(root + '/agents')
      .set(header, betaToken())
      .send({ name: 'Assistente Beta' })
      .expect(201);
    const beta = betaCreated.body.data;
    const betaAccount = await api
      .get(root + '/account')
      .set(header, betaToken())
      .expect(200);
    assert.deepEqual(betaAccount.body.data.agents, [
      { id: beta.id, name: 'Assistente Beta', hostId: 'host_b' },
    ]);
    assert.deepEqual(
      betaAccount.body.data.hosts.map((h: { id: string }) => h.id),
      ['host_b'],
    );
    await api
      .get(root + '/agents/' + agent.body.data.id)
      .set(header, betaToken())
      .set('X-Knowledge-Host', hostId)
      .expect(404);
    const betaBoard = await api.get(root).set(header, betaToken()).expect(200);
    assert.ok(betaBoard.body.data.jobs.length);
    await api
      .get(root + '/' + betaBoard.body.data.jobs[0].id)
      .set(header, token())
      .expect(404);
    await api
      .get(root + '/agents/' + beta.id)
      .set(header, token())
      .set('X-Knowledge-Host', 'host_b')
      .expect(404);
    const detail = await api
      .get(root + '/agents/' + agent.body.data.id)
      .set(header, token())
      .set('X-Knowledge-Host', hostId)
      .expect(200);
    assert.equal(detail.body.data.hostId, hostId);
    const listed = await api
      .get(root + '/account')
      .set(header, token())
      .expect(200);
    assert.equal(listed.body.data.agents.length, 1);
    assert.ok(
      !listed.body.data.hosts.some((h: { id: string }) => h.id === 'host_b'),
    );
    assert.deepEqual(
      listed.body.data.agents.find(
        (a: { id: string }) => a.id === agent.body.data.id,
      ),
      { id: agent.body.data.id, name: 'Assistente Alpha', hostId },
    );
    assert.equal(
      listed.body.data.hosts.find((h: { id: string }) => h.id === hostId)
        .integrated,
      false,
    );
    await post('/agents')
      .set('X-Knowledge-Host', 'host_b')
      .send({ name: 'Negado' })
      .expect(404);
    for (const [name, buffer] of [
      ['manual.pdf', textPdf('Chave SOLAR-918')],
      ['guia.docx', wordFile()],
      ['nota.txt', Buffer.from('Chave LUNAR-431')],
    ] as const) {
      const res = await post('')
        .set('Idempotency-Key', randomUUID())
        .attach('file', buffer, name)
        .expect(201);
      const original = await api
        .get(root + '/' + res.body.data.id + '/original')
        .set(header, token())
        .expect(200);
      assert.deepEqual(original.body, buffer);
      assert.ok(await nextJob());
    }
    const snapshot = await api.get(root).set(header, token()).expect(200);
    const release = snapshot.body.data.releases.find(
      (r: { status: string }) => r.status === 'building',
    );
    assert.equal(
      snapshot.body.data.documents.filter(
        (x: { release: string }) => x.release === release.id,
      ).length,
      4,
    );
    await post('/' + release.id + '/validate').expect(201);
    await api
      .post(root + '/' + release.id + '/publish')
      .set(header, token('bob'))
      .expect(403);
    await post('/' + release.id + '/publish').expect(201);
    const identity = verifyEmbedToken(token())!;
    const service = new MessageProcessingService(
      { load: async () => ({}) } as unknown as HostContextService,
      {
        aiProvider: {
          name: 'synthetic',
          describe: () => 'synthetic',
          respond: async ({ context, message }) => {
            const evidence = context.knowledge_context ?? '';
            assert.ok(!evidence.includes('BETA-4836'));
            assert.ok(evidence.includes('SOLAR-918'), evidence.slice(0, 600));
            const term = message.split(' ').at(-1);
            const result = evidence
              .match(/(?:SOLAR|LUNAR|QUARTZO|MARTE)-\d+/g)
              ?.find((value) => value.startsWith(term!));
            return { response: result ?? 'Sem evidência', suggestions: null };
          },
        },
      },
    );
    for (const extra of [false, true]) {
      if (extra) {
        await post('')
          .set('Idempotency-Key', randomUUID())
          .attach('file', Buffer.from('Chave MARTE-802'), 'extra.txt')
          .expect(201);
        assert.ok(await nextJob());
        const again = await api.get(root).set(header, token()).expect(200);
        const next = again.body.data.releases.find(
          (r: { status: string }) => r.status === 'building',
        );
        await post('/' + next.id + '/validate').expect(201);
        await post('/' + next.id + '/publish').expect(201);
      }
      for (const expected of [
        'SOLAR-918',
        'LUNAR-431',
        'QUARTZO-715',
        'AUSENTE',
        ...(extra ? ['MARTE-802'] : []),
      ]) {
        const response = await service.processRestMessage(
          identity.userId,
          {
            message:
              'Segundo o manual, qual o código ' + expected.split('-')[0],
            message_id: randomUUID(),
            request_id: randomUUID(),
            origin: 'frontend',
            config: DEFAULT_CHAT_CONFIG,
          },
          'a',
          undefined,
          identity,
        );
        assert.equal(
          response.ai_response,
          expected === 'AUSENTE' ? 'Sem evidência' : expected,
        );
      }
    }
    console.log(
      'HTTP Registry, PDF/DOCX/TXT, contexto e respostas sintéticas confirmados',
    );
    const directUser = await exerciseDirect(app);
    if (process.env.PANEL_BROWSER === '1') {
      const { exerciseBrowser } = await import('./panel-browser.mjs');
      await exerciseBrowser(app, token, nextJob, directUser);
    }
  } finally {
    await app.close();
  }
}
