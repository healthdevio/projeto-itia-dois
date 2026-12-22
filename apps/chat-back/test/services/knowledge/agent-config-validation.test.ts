import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DEFAULT_AGENT_CONFIG } from '../../../../packages/sdk/src/agent-config.js';
import { WidgetController } from '../../../src/controllers/widget.controller.js';
import {
  attachVerifiedRequestIdentity,
  type RequestIdentity,
} from '../../../src/middleware/identity.js';
import {
  AgentConfigService,
  parseAgentConfigInput,
} from '../../../src/services/knowledge/agent-config.js';

const valid = {
  name: '  Assistente Comercial  ',
  description: 'Vendas',
  welcomeMessage: 'Olá!',
  widgetTitle: 'Comercial',
  theme: 'dark' as const,
  customInstructions: 'Seja objetivo.',
  scope: 'Propostas',
  boundaries: 'Sem descontos.',
  insufficientEvidenceMessage: 'Sem dados suficientes.',
};

describe('validação da configuração do agente no backend', () => {
  it('normaliza o payload válido e rejeita campos protegidos ou desconhecidos', () => {
    const parsed = parseAgentConfigInput(valid);
    assert.equal(parsed.name, 'Assistente Comercial');
    assert.equal(parsed.theme, 'dark');

    for (const field of [
      'model',
      'temperature',
      'toolPermissions',
      'apiKey',
      'provider',
      'humanHandoff',
    ]) {
      assert.throws(
        () => parseAgentConfigInput({ ...valid, [field]: 'x' }),
        /protegido|não permitido/,
        field,
      );
    }
    assert.throws(
      () => parseAgentConfigInput({ ...valid, unknownField: 'x' }),
      /não permitido/,
    );
    assert.throws(
      () => parseAgentConfigInput({ ...valid, theme: 'sepia' }),
      /tema válido/,
    );
    assert.throws(
      () => parseAgentConfigInput({ ...valid, name: '   ' }),
      /obrigatório/,
    );
    assert.throws(
      () =>
        parseAgentConfigInput({
          ...valid,
          customInstructions: 'x'.repeat(4001),
        }),
      /no máximo 4000/,
    );
  });

  it('usa padrões sem consultar o banco quando falta identidade confiável de widget', async () => {
    const service = new AgentConfigService();
    assert.deepEqual(
      await service.getRuntime({ userId: 'anonymous' }),
      DEFAULT_AGENT_CONFIG,
    );
    const widget: RequestIdentity = {
      userId: 'registry:user',
      tenantId: 'tenant-a',
      widget: {
        agentId: 'agent-a',
        origin: 'https://host.test',
        installation: false,
        name: 'Suporte Técnico',
        active: true,
        hostName: 'Portal',
      },
    };
    const runtime = await service.getRuntime(widget);
    assert.equal(runtime.name, 'Suporte Técnico');
    assert.equal(runtime.customInstructions, '');
    assert.equal(runtime.widgetTitle, DEFAULT_AGENT_CONFIG.widgetTitle);
    assert.deepEqual(await service.getPublic({ userId: 'anonymous' }), {
      name: DEFAULT_AGENT_CONFIG.name,
      description: DEFAULT_AGENT_CONFIG.description,
      welcomeMessage: DEFAULT_AGENT_CONFIG.welcomeMessage,
      widgetTitle: DEFAULT_AGENT_CONFIG.widgetTitle,
      theme: DEFAULT_AGENT_CONFIG.theme,
    });
  });
});

describe('endpoint público do widget', () => {
  const identity = (installation = false): RequestIdentity => ({
    userId: 'registry:user',
    tenantId: 'tenant-a',
    knowledgeHostId: 'host_a',
    integrationId: 'portal',
    widget: {
      agentId: 'agent-a',
      origin: 'https://host.test',
      installation,
      name: 'Assistente Comercial',
      active: true,
      hostName: 'Portal',
    },
  });

  it('devolve a configuração pública resolvida para a identidade verificada', async () => {
    const seen: RequestIdentity[] = [];
    const controller = new WidgetController({
      getPublic: async (value: RequestIdentity) => {
        seen.push(value);
        return {
          name: 'Assistente Comercial',
          description: 'Vendas',
          welcomeMessage: 'Olá!',
          widgetTitle: 'Comercial',
          theme: 'dark',
        };
      },
    } as unknown as AgentConfigService);
    const request: Parameters<WidgetController['session']>[0] = {} as never;
    attachVerifiedRequestIdentity(request, identity());
    const response = await controller.session(request);
    assert.deepEqual(response, {
      agentId: 'agent-a',
      config: {
        name: 'Assistente Comercial',
        description: 'Vendas',
        welcomeMessage: 'Olá!',
        widgetTitle: 'Comercial',
        theme: 'dark',
      },
    });
    assert.equal(seen[0]?.tenantId, 'tenant-a');
    assert.equal(seen[0]?.knowledgeHostId, 'host_a');
    assert.equal('customInstructions' in response.config, false);

    const installationRequest: Parameters<WidgetController['session']>[0] =
      {} as never;
    attachVerifiedRequestIdentity(installationRequest, identity(true));
    await assert.rejects(() => controller.session(installationRequest));

    const anonymous: Parameters<WidgetController['session']>[0] = {} as never;
    await assert.rejects(() => controller.session(anonymous));
  });

  it('mantém padrões públicos quando o serviço de configuração não está disponível', async () => {
    const controller = new WidgetController();
    const request: Parameters<WidgetController['session']>[0] = {} as never;
    attachVerifiedRequestIdentity(request, identity());
    const response = await controller.session(request);
    assert.deepEqual(response, {
      agentId: 'agent-a',
      config: {
        name: 'Assistente Comercial',
        description: DEFAULT_AGENT_CONFIG.description,
        welcomeMessage: DEFAULT_AGENT_CONFIG.welcomeMessage,
        widgetTitle: DEFAULT_AGENT_CONFIG.widgetTitle,
        theme: DEFAULT_AGENT_CONFIG.theme,
      },
    });
  });
});
