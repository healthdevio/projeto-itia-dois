import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

import {
  DEFAULT_AGENT_CONFIG,
  type AgentConfigRecord,
} from '../../packages/sdk/src/agent-config.ts';
import {
  agentConfigCounter,
  agentConfigsEqual,
  agentConfigThemeLabel,
  agentConfigValuesFromRecord,
  validateAgentConfigDraft,
} from '../src/adminAgentConfig.ts';
import {
  DEFAULT_PUBLIC_AGENT_CONFIG,
  readWidgetSessionConfig,
} from '../src/agentConfig.ts';
import { readEmbedTitle } from '../src/embed/embed-mode.ts';
import {
  configuredThemeMode,
  selectThemeOverride,
  shouldPersistLocalTheme,
} from '../src/theme-preference.ts';

const values = {
  ...DEFAULT_AGENT_CONFIG,
  name: 'Assistente Comercial',
  description: 'Ajuda em vendas',
  welcomeMessage: 'Olá do comercial',
  widgetTitle: 'Comercial',
  theme: 'dark' as const,
  customInstructions: 'Use apenas o catálogo.',
  scope: 'Vendas',
  boundaries: 'Não prometa descontos.',
  insufficientEvidenceMessage: 'Sem dados comerciais suficientes.',
};

const record: AgentConfigRecord = {
  agentId: 'agent-a',
  hostId: 'host_a',
  ...values,
  version: 2,
  updatedAt: '2026-12-22T10:00:00.000Z',
};

describe('helpers do formulário de configuração do agente', () => {
  it('copia somente os campos editáveis e detecta alterações não salvas', () => {
    const draft = agentConfigValuesFromRecord(record);
    assert.deepEqual(draft, values);
    assert.equal(agentConfigsEqual(record, draft), true);
    assert.equal('agentId' in draft, false);
    assert.equal(
      agentConfigsEqual(record, { ...draft, welcomeMessage: 'Outra saudação' }),
      false,
    );
  });

  it('valida o rascunho com trim e devolve erros por campo', () => {
    const valid = validateAgentConfigDraft({
      ...values,
      name: '  Assistente Comercial  ',
    });
    assert.equal(valid.ok, true);
    if (valid.ok) assert.equal(valid.value.name, 'Assistente Comercial');

    const invalid = validateAgentConfigDraft({
      ...values,
      name: '   ',
      theme: 'sepia' as never,
      customInstructions: 'x'.repeat(4001),
    });
    assert.equal(invalid.ok, false);
    if (!invalid.ok) {
      assert.match(invalid.errors.name ?? '', /obrigatório/);
      assert.match(invalid.errors.theme ?? '', /tema/);
      assert.match(invalid.errors.customInstructions ?? '', /no máximo/);
    }
  });

  it('exibe contador e rótulo do tema suportado', () => {
    assert.equal(agentConfigCounter('Comercial', 'widgetTitle'), '9/80');
    assert.equal(agentConfigThemeLabel('auto'), 'Automático');
    assert.equal(agentConfigThemeLabel('light'), 'Claro');
    assert.equal(agentConfigThemeLabel('dark'), 'Escuro');
  });
});

describe('configuração pública recebida pelo widget', () => {
  it('usa padrões seguros na ausência de sessão ou payload inválido', () => {
    assert.deepEqual(DEFAULT_PUBLIC_AGENT_CONFIG, {
      name: 'Chat Omnia',
      description: 'Seu assistente de IA',
      welcomeMessage: 'Olá, como posso ajudar hoje?',
      widgetTitle: 'Chat Omnia',
      theme: 'auto',
    });
    assert.deepEqual(
      readWidgetSessionConfig(null),
      DEFAULT_PUBLIC_AGENT_CONFIG,
    );
    assert.deepEqual(readWidgetSessionConfig([]), DEFAULT_PUBLIC_AGENT_CONFIG);
    assert.deepEqual(
      readWidgetSessionConfig({ config: null }),
      DEFAULT_PUBLIC_AGENT_CONFIG,
    );
  });

  it('descarta campos privados e preenche campos públicos ausentes com padrões', () => {
    const parsed = readWidgetSessionConfig({
      agentId: 'agent-a',
      config: {
        name: 'Suporte Técnico',
        description: 'Ajuda técnica',
        welcomeMessage: 'Olá do suporte',
        widgetTitle: 'Suporte',
        theme: 'light',
        customInstructions: 'segredo privado',
        scope: 'segredo escopo',
        boundaries: 'segredo limites',
        insufficientEvidenceMessage: 'segredo fallback',
        apiKey: 'segredo api',
      },
    });
    assert.deepEqual(parsed, {
      name: 'Suporte Técnico',
      description: 'Ajuda técnica',
      welcomeMessage: 'Olá do suporte',
      widgetTitle: 'Suporte',
      theme: 'light',
    });
    assert.doesNotMatch(
      JSON.stringify(parsed),
      /segredo|customInstructions|scope|boundaries|insufficient|apiKey/i,
    );

    const partial = readWidgetSessionConfig({
      config: {
        name: '',
        welcomeMessage: '   ',
        widgetTitle: null,
        theme: 'invalido',
      },
    });
    assert.equal(partial.name, 'Chat Omnia');
    assert.equal(partial.welcomeMessage, 'Olá, como posso ajudar hoje?');
    assert.equal(partial.widgetTitle, 'Chat Omnia');
    assert.equal(partial.theme, 'auto');
    assert.equal(partial.description, 'Seu assistente de IA');
  });
});

describe('precedência de tema e título do embed', () => {
  it('aplica embed explícito > configuração persistida > preferência local', () => {
    assert.equal(selectThemeOverride(null, 'auto'), null);
    assert.equal(selectThemeOverride(null, undefined), null);
    assert.equal(configuredThemeMode('auto'), null);
    assert.equal(selectThemeOverride(null, 'dark'), 'dark');
    assert.equal(selectThemeOverride(null, 'light'), 'light');
    assert.equal(selectThemeOverride('light', 'dark'), 'light');
    assert.equal(selectThemeOverride('dark', 'light'), 'dark');
    assert.equal(selectThemeOverride('dark', 'auto'), 'dark');
  });

  it('não grava preferência local quando embed/config controlam o tema', () => {
    assert.equal(shouldPersistLocalTheme(null, 'auto'), true);
    assert.equal(shouldPersistLocalTheme(null, undefined), true);
    assert.equal(shouldPersistLocalTheme(null, 'dark'), false);
    assert.equal(shouldPersistLocalTheme('light', 'auto'), false);
    assert.equal(shouldPersistLocalTheme('dark', 'light'), false);
  });

  it('aceita apenas título explícito válido no embed', () => {
    assert.equal(readEmbedTitle('?embed=1&title=%20Comercial%20'), 'Comercial');
    assert.equal(readEmbedTitle('?embed=1&title='), null);
    assert.equal(readEmbedTitle('?embed=1&title=%20%20'), null);
    assert.equal(readEmbedTitle('?embed=1&title=' + 'x'.repeat(81)), null);
    assert.equal(readEmbedTitle('?embed=1&title=Linha%00quebrada'), null);
    assert.equal(readEmbedTitle('?embed=1'), null);
  });
});

describe('painel administrativo da configuração do agente', () => {
  it('inclui as seções, proteções e estados exigidos no editor', async () => {
    const [admin, css] = await Promise.all([
      readFile(new URL('../src/Admin.tsx', import.meta.url), 'utf8'),
      readFile(new URL('../src/admin.css', import.meta.url), 'utf8'),
    ]);
    for (const section of [
      'Identidade e aparência',
      'Comportamento',
      'Resposta sem evidência',
      'Prévia do widget',
      'Salvar configuração',
      'Descartar alterações',
      'Tentar novamente',
      'Selecione um agente para editar sua configuração.',
    ]) {
      assert.ok(admin.includes(section), `Painel sem ${section}`);
    }
    assert.match(admin, /Há alterações não salvas/);
    assert.match(admin, /beforeunload/);
    assert.match(admin, /window\.confirm/);
    assert.match(admin, /clearConfigState\(\)/);
    assert.match(admin, /disabled=\{!edit \|\| configSaving\}/);
    assert.match(
      admin,
      /disabled=\{\s*!configValid \|\| !configDirty \|\| configSaving\s*\}/,
    );
    assert.match(admin, /aria-invalid=\{Boolean\(error\)\}/);
    assert.match(admin, /Configuração editorial do agente selecionado/);
    assert.match(
      admin,
      /Regras de\s+segurança, autorização e uso da base de conhecimento/,
    );
    assert.match(
      admin,
      /call<AgentConfigRecord>\(\s*host,\s*actor,\s*`\/agents\/\$\{agent\}\/config`,\s*'GET',/,
    );
    assert.match(
      admin,
      /call<AgentConfigRecord>\(\s*host,\s*actor,\s*`\/agents\/\$\{agent\}\/config`,\s*'PUT',/,
    );
    assert.match(admin, /call<Account>\(\s*'',\s*actor,\s*'\/account',?\s*\)/);
    assert.match(css, /\.agent-config-preview-theme-dark/);
    assert.match(css, /\.agent-config-counter/);
    assert.match(css, /\.agent-config-error/);
  });
});
