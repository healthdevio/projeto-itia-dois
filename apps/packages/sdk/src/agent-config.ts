/**
 * Configuração de agente compartilhada entre o painel administrativo, o Core
 * e o widget. Os limites, padrões e allowlist pública ficam em um único lugar
 * para que backend, formulário e widget não divirjam.
 */

export const AGENT_CONFIG_THEMES = ['auto', 'light', 'dark'] as const;
export type AgentConfigTheme = (typeof AGENT_CONFIG_THEMES)[number];

export const AGENT_CONFIG_FIELDS = [
  'name',
  'description',
  'welcomeMessage',
  'widgetTitle',
  'theme',
  'customInstructions',
  'scope',
  'boundaries',
  'insufficientEvidenceMessage',
] as const;
export type AgentConfigField = (typeof AGENT_CONFIG_FIELDS)[number];

/** Campos privados/protegidos que nunca podem ser aceitos pela API de configuração. */
export const AGENT_CONFIG_PROTECTED_FIELDS = [
  'model',
  'modelId',
  'temperature',
  'topP',
  'maxTokens',
  'tools',
  'toolPermissions',
  'permissions',
  'apiKey',
  'provider',
  'humanHandoff',
  'handoff',
] as const;

export interface AgentConfigValues {
  /** Nome de exibição do agente. */
  name: string;
  /** Descrição curta exibida no cabeçalho e no painel. */
  description: string;
  /** Saudação exibida no início de uma nova conversa. */
  welcomeMessage: string;
  /** Título exibido no cabeçalho do widget e no iframe. */
  widgetTitle: string;
  /** Tema inicial suportado pelo widget. `auto` preserva o comportamento anterior. */
  theme: AgentConfigTheme;
  /** Instruções privadas de comportamento do agente. */
  customInstructions: string;
  /** Escopo de atuação do agente. */
  scope: string;
  /** Limites e restrições privados do agente. */
  boundaries: string;
  /** Resposta usada quando uma consulta à base não encontra evidência suficiente. */
  insufficientEvidenceMessage: string;
}

export interface PublicAgentConfig {
  name: string;
  description: string;
  welcomeMessage: string;
  widgetTitle: string;
  theme: AgentConfigTheme;
}

export interface AgentConfigRecord extends AgentConfigValues {
  agentId: string;
  hostId: string;
  version: number;
  updatedAt: string | null;
}

export const AGENT_CONFIG_LIMITS = {
  name: 80,
  description: 240,
  welcomeMessage: 500,
  widgetTitle: 80,
  customInstructions: 4000,
  scope: 1200,
  boundaries: 2000,
  insufficientEvidenceMessage: 1000,
} as const;

export const DEFAULT_AGENT_CONFIG: AgentConfigValues = {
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
};

export function isAgentConfigTheme(value: unknown): value is AgentConfigTheme {
  return (
    typeof value === 'string' &&
    (AGENT_CONFIG_THEMES as readonly string[]).includes(value)
  );
}

/**
 * Devolve configuração padrão preservando o nome já cadastrado para o agente
 * quando ele existir. O restante mantém o comportamento anterior do widget.
 */
export function defaultAgentConfig(
  agentName?: string | null,
): AgentConfigValues {
  const name =
    typeof agentName === 'string' && agentName.trim()
      ? agentName.trim().slice(0, AGENT_CONFIG_LIMITS.name)
      : DEFAULT_AGENT_CONFIG.name;
  return { ...DEFAULT_AGENT_CONFIG, name };
}

export type AgentConfigValidationResult =
  | { ok: true; value: AgentConfigValues }
  | {
      ok: false;
      errors: Partial<Record<AgentConfigField | 'general', string>>;
    };

const INVALID_CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/;
const REQUIRED_FIELDS: readonly AgentConfigField[] = [
  'name',
  'welcomeMessage',
  'widgetTitle',
  'insufficientEvidenceMessage',
];

/**
 * Validação única para servidor e formulário. Rejeita campos desconhecidos
 * (inclusive protegidos), aplica trim, limites e regras de obrigatoriedade.
 */
export function validateAgentConfigInput(
  input: unknown,
): AgentConfigValidationResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      ok: false,
      errors: { general: 'Envie um objeto de configuração.' },
    };
  }
  const raw = input as Record<string, unknown>;
  const errors: Partial<Record<AgentConfigField | 'general', string>> = {};
  const allowed = new Set<string>(AGENT_CONFIG_FIELDS);
  const unknown = Object.keys(raw).filter((key) => !allowed.has(key));
  if (unknown.length > 0) {
    const protectedFound = unknown.filter((key) =>
      (AGENT_CONFIG_PROTECTED_FIELDS as readonly string[]).includes(key),
    );
    errors.general =
      protectedFound.length > 0
        ? `Campo protegido não permitido: ${protectedFound.join(', ')}.`
        : `Campo não permitido: ${unknown.join(', ')}.`;
  }

  const values = {} as Record<AgentConfigField, string>;
  for (const field of AGENT_CONFIG_FIELDS) {
    if (field === 'theme') continue;
    const value = raw[field];
    if (typeof value !== 'string') {
      errors[field] = 'Informe um texto.';
      continue;
    }
    if (INVALID_CONTROL_CHARS.test(value)) {
      errors[field] = 'Remova caracteres de controle do texto.';
      continue;
    }
    const trimmed = value.trim();
    const limit =
      AGENT_CONFIG_LIMITS[field as keyof typeof AGENT_CONFIG_LIMITS];
    if (REQUIRED_FIELDS.includes(field) && !trimmed) {
      errors[field] = 'Este campo é obrigatório.';
      continue;
    }
    if (trimmed.length > limit) {
      errors[field] = `Use no máximo ${limit} caracteres.`;
      continue;
    }
    values[field] = trimmed;
  }

  const theme = raw.theme;
  if (!isAgentConfigTheme(theme)) {
    errors.theme = 'Escolha um tema válido: automático, claro ou escuro.';
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name: values.name,
      description: values.description,
      welcomeMessage: values.welcomeMessage,
      widgetTitle: values.widgetTitle,
      theme: theme as AgentConfigTheme,
      customInstructions: values.customInstructions,
      scope: values.scope,
      boundaries: values.boundaries,
      insufficientEvidenceMessage: values.insufficientEvidenceMessage,
    },
  };
}

/**
 * Allowlist pública do widget. Copia somente campos visuais e nunca inclui
 * instruções, escopo, limites ou mensagem de fallback privados.
 */
export function pickPublicAgentConfig(
  config: Partial<AgentConfigValues> | null | undefined,
): PublicAgentConfig {
  const source = config ?? DEFAULT_AGENT_CONFIG;
  const required = (
    value: unknown,
    fallback: string,
    limit: number,
  ): string => {
    if (typeof value !== 'string') return fallback;
    const trimmed = value.trim().slice(0, limit);
    return trimmed || fallback;
  };
  const optional = (value: unknown, limit: number, fallback: string): string =>
    typeof value === 'string' ? value.trim().slice(0, limit) : fallback;
  return {
    name: required(
      source.name,
      DEFAULT_AGENT_CONFIG.name,
      AGENT_CONFIG_LIMITS.name,
    ),
    description: optional(
      source.description,
      AGENT_CONFIG_LIMITS.description,
      DEFAULT_AGENT_CONFIG.description,
    ),
    welcomeMessage: required(
      source.welcomeMessage,
      DEFAULT_AGENT_CONFIG.welcomeMessage,
      AGENT_CONFIG_LIMITS.welcomeMessage,
    ),
    widgetTitle: required(
      source.widgetTitle,
      DEFAULT_AGENT_CONFIG.widgetTitle,
      AGENT_CONFIG_LIMITS.widgetTitle,
    ),
    theme: isAgentConfigTheme(source.theme)
      ? source.theme
      : DEFAULT_AGENT_CONFIG.theme,
  };
}

/**
 * Lê uma resposta pública não confiável descartando qualquer campo fora da
 * allowlist. Usado no widget antes de renderizar o que veio da rede.
 */
export function readPublicAgentConfig(
  value: unknown,
  agentName?: string | null,
): PublicAgentConfig {
  const defaults = pickPublicAgentConfig(defaultAgentConfig(agentName));
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return defaults;
  }
  const raw = value as Record<string, unknown>;
  const requiredText = (candidate: unknown, fallback: string): string =>
    typeof candidate === 'string' && candidate.trim() ? candidate : fallback;
  return pickPublicAgentConfig({
    name: requiredText(raw.name, defaults.name),
    description:
      typeof raw.description === 'string'
        ? raw.description
        : defaults.description,
    welcomeMessage: requiredText(raw.welcomeMessage, defaults.welcomeMessage),
    widgetTitle: requiredText(raw.widgetTitle, defaults.widgetTitle),
    theme: isAgentConfigTheme(raw.theme) ? raw.theme : defaults.theme,
  });
}
