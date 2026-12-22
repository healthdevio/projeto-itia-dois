import {
  AGENT_CONFIG_FIELDS,
  AGENT_CONFIG_LIMITS,
  validateAgentConfigInput,
  type AgentConfigField,
  type AgentConfigValues,
} from '../../packages/sdk/src/agent-config.ts';

export type AgentConfigFormErrors = Partial<
  Record<AgentConfigField | 'general', string>
>;

export function agentConfigValuesFromRecord(
  source: AgentConfigValues,
): AgentConfigValues {
  return {
    name: source.name,
    description: source.description,
    welcomeMessage: source.welcomeMessage,
    widgetTitle: source.widgetTitle,
    theme: source.theme,
    customInstructions: source.customInstructions,
    scope: source.scope,
    boundaries: source.boundaries,
    insufficientEvidenceMessage: source.insufficientEvidenceMessage,
  };
}

export function agentConfigsEqual(
  a: AgentConfigValues,
  b: AgentConfigValues,
): boolean {
  return AGENT_CONFIG_FIELDS.every((field) => a[field] === b[field]);
}

export function agentConfigCounter(
  value: string,
  field: keyof typeof AGENT_CONFIG_LIMITS,
): string {
  return `${value.length}/${AGENT_CONFIG_LIMITS[field]}`;
}

export function validateAgentConfigDraft(
  draft: AgentConfigValues,
):
  | { ok: true; value: AgentConfigValues }
  | { ok: false; errors: AgentConfigFormErrors } {
  return validateAgentConfigInput(draft);
}

export function agentConfigThemeLabel(
  theme: AgentConfigValues['theme'],
): string {
  if (theme === 'light') return 'Claro';
  if (theme === 'dark') return 'Escuro';
  return 'Automático';
}
