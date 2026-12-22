import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  AGENT_CONFIG_LIMITS,
  AGENT_CONFIG_PROTECTED_FIELDS,
  DEFAULT_AGENT_CONFIG,
  defaultAgentConfig,
  pickPublicAgentConfig,
  readPublicAgentConfig,
  validateAgentConfigInput,
} from '../dist/index.js';

const valid = {
  name: 'Assistente Comercial',
  description: 'Ajuda em vendas',
  welcomeMessage: 'Olá! Como posso ajudar?',
  widgetTitle: 'Comercial',
  theme: 'dark',
  customInstructions: 'Seja objetivo.',
  scope: 'Dúvidas de vendas',
  boundaries: 'Não prometa descontos.',
  insufficientEvidenceMessage:
    'Não encontrei essa informação na base do Comercial.',
};

describe('agent config SDK', () => {
  it('centraliza padrões compatíveis com o widget anterior', () => {
    assert.deepEqual(DEFAULT_AGENT_CONFIG, {
      name: 'Chat Omnia',
      description: 'Seu assistente de IA',
      welcomeMessage: 'Olá, como posso ajudar hoje?',
      widgetTitle: 'Chat Omnia',
      theme: 'auto',
      customInstructions: '',
      scope: '',
      boundaries: '',
      insufficientEvidenceMessage:
        'Não encontrei informações suficientes na base de conhecimento para responder com segurança. Tente reformular a pergunta ou informar mais detalhes.',
    });
    assert.equal(defaultAgentConfig().name, 'Chat Omnia');
    assert.equal(
      defaultAgentConfig('  Suporte Técnico  ').name,
      'Suporte Técnico',
    );
    assert.equal(
      defaultAgentConfig('x'.repeat(AGENT_CONFIG_LIMITS.name + 10)).name.length,
      AGENT_CONFIG_LIMITS.name,
    );
  });

  it('valida o formulário completo com trim e rejeita campos protegidos', () => {
    const result = validateAgentConfigInput({
      ...valid,
      name: '  Assistente Comercial  ',
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.value.name, 'Assistente Comercial');
    assert.equal(result.value.theme, 'dark');

    for (const field of AGENT_CONFIG_PROTECTED_FIELDS) {
      const rejected = validateAgentConfigInput({ ...valid, [field]: 'x' });
      assert.equal(rejected.ok, false, field);
      if (rejected.ok) continue;
      assert.match(rejected.errors.general ?? '', /protegido|não permitido/);
    }
    const unknown = validateAgentConfigInput({ ...valid, systemPrompt: 'x' });
    assert.equal(unknown.ok, false);
    if (!unknown.ok) assert.match(unknown.errors.general ?? '', /systemPrompt/);
  });

  it('rejeita tipos, obrigatórios vazios, limites, tema e caracteres de controle', () => {
    assert.equal(validateAgentConfigInput(null).ok, false);
    assert.equal(validateAgentConfigInput([]).ok, false);
    assert.equal(validateAgentConfigInput('texto').ok, false);

    for (const field of [
      'name',
      'welcomeMessage',
      'widgetTitle',
      'insufficientEvidenceMessage',
    ]) {
      const result = validateAgentConfigInput({ ...valid, [field]: '   ' });
      assert.equal(result.ok, false, field);
      if (!result.ok) assert.match(result.errors[field] ?? '', /obrigatório/);
    }

    const invalidTheme = validateAgentConfigInput({
      ...valid,
      theme: 'sepia',
    });
    assert.equal(invalidTheme.ok, false);
    if (!invalidTheme.ok) assert.match(invalidTheme.errors.theme ?? '', /tema/);

    const tooLong = validateAgentConfigInput({
      ...valid,
      description: 'x'.repeat(AGENT_CONFIG_LIMITS.description + 1),
      customInstructions: 42,
    });
    assert.equal(tooLong.ok, false);
    if (!tooLong.ok) {
      assert.match(tooLong.errors.description ?? '', /no máximo/);
      assert.match(tooLong.errors.customInstructions ?? '', /texto/);
    }

    const control = validateAgentConfigInput({
      ...valid,
      scope: 'linha\u0000inválida',
    });
    assert.equal(control.ok, false);
    if (!control.ok) assert.match(control.errors.scope ?? '', /controle/);
  });

  it('expõe somente a allowlist pública e descarta campos privados', () => {
    const publicConfig = pickPublicAgentConfig({
      ...valid,
      customInstructions: 'segredo comercial',
      scope: 'segredo escopo',
      boundaries: 'segredo limites',
      insufficientEvidenceMessage: 'segredo fallback',
      apiKey: 'chave-secreta',
      systemPrompt: 'prompt-secreto',
    });
    assert.deepEqual(publicConfig, {
      name: 'Assistente Comercial',
      description: 'Ajuda em vendas',
      welcomeMessage: 'Olá! Como posso ajudar?',
      widgetTitle: 'Comercial',
      theme: 'dark',
    });
    const serialized = JSON.stringify(publicConfig);
    assert.doesNotMatch(
      serialized,
      /segredo|chave-secreta|prompt-secreto|apiKey|customInstructions|boundaries|scope|insufficient/i,
    );
  });

  it('usa padrões seguros para campos públicos vazios ou inválidos', () => {
    const fallback = pickPublicAgentConfig({
      name: '   ',
      description: '  ',
      welcomeMessage: '',
      widgetTitle: null,
      theme: 'invalido',
    });
    assert.equal(fallback.name, DEFAULT_AGENT_CONFIG.name);
    assert.equal(fallback.description, '');
    assert.equal(fallback.widgetTitle, DEFAULT_AGENT_CONFIG.widgetTitle);
    assert.equal(fallback.welcomeMessage, DEFAULT_AGENT_CONFIG.welcomeMessage);
    assert.equal(fallback.theme, 'auto');

    const read = readPublicAgentConfig(
      {
        name: 'Suporte Técnico',
        description: 'Ajuda técnica',
        welcomeMessage: 'Olá do suporte',
        widgetTitle: 'Suporte',
        theme: 'light',
        apiKey: 'não deve passar',
        customInstructions: 'não deve passar',
      },
      'Nome do Registry',
    );
    assert.deepEqual(read, {
      name: 'Suporte Técnico',
      description: 'Ajuda técnica',
      welcomeMessage: 'Olá do suporte',
      widgetTitle: 'Suporte',
      theme: 'light',
    });

    const defaultsFromRegistry = readPublicAgentConfig(
      {
        name: '',
        widgetTitle: '',
        welcomeMessage: '',
        theme: 'blue',
        record: 'x',
      },
      'Agente do Registry',
    );
    assert.equal(defaultsFromRegistry.name, 'Agente do Registry');
    assert.equal(
      defaultsFromRegistry.widgetTitle,
      DEFAULT_AGENT_CONFIG.widgetTitle,
    );
    assert.equal(
      defaultsFromRegistry.welcomeMessage,
      DEFAULT_AGENT_CONFIG.welcomeMessage,
    );
    assert.equal(defaultsFromRegistry.theme, 'auto');
  });
});
