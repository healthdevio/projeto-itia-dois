import type { Detection, ErrorCode, ProtectionDecision } from './types.js';

export interface ExternalSendConfig {
  enabled: boolean;
  defaultAction: 'mask' | 'block' | 'allow';
  hmacKey: string | undefined;
  blockOnSensitive: boolean;
  auditEnabled: boolean;
}

export interface PolicyResult {
  decision: ProtectionDecision;
  reason: string;
}

/**
 * Carrega a configuracao da política de envio externo a partir de
 * variáveis de ambiente. Todas sao opcionais; comportamento seguro por padrao.
 *
 * Padrao (ausência de configuracao):
 * - enabled: true
 * - defaultAction: mask
 * - hmacKey: indefinido (obrigatorio quando defaultAction e mask)
 * - blockOnSensitive: false
 * - auditEnabled: true
 *
 * A opcao `allow` permite o envio do texto original para a NVIDIA.
 * Nao e usada como fallback: nunca e selecionada implicitamente quando
 * a protecao falha.
 */
export function loadExternalSendConfig(
  env: NodeJS.ProcessEnv = process.env,
): ExternalSendConfig {
  const enabled = env.EMBEDDING_EXTERNAL_SEND_ENABLED !== 'false';

  const rawAction = env.EMBEDDING_EXTERNAL_SEND_DEFAULT_ACTION ?? 'mask';
  const defaultAction =
    rawAction === 'block' || rawAction === 'allow' ? rawAction : 'mask';

  const hmacKey = env.EMBEDDING_PROTECTION_HMAC_KEY;
  const blockOnSensitive =
    env.EMBEDDING_PROTECTION_BLOCK_ON_SENSITIVE === 'true';
  const auditEnabled = env.EMBEDDING_PROTECTION_AUDIT_ENABLED !== 'false';

  return {
    enabled,
    defaultAction,
    hmacKey,
    blockOnSensitive,
    auditEnabled,
  };
}

/**
 * Decide se o texto pode ser enviado ao provider externo, com base na
 * configuracao e nas detecções de dados sensíveis.
 *
 * Regras de falha segura:
 * - Se o envio externo estiver desabilitado -> block.
 * - Se blockOnSensitive estiver ativo e houver detecções -> block.
 * - Se defaultAction for block -> block.
 * - Se defaultAction for allow -> permit (configuracao explícita, nunca fallback).
 * - Se defaultAction for mask:
 *     - sem chave HMAC -> block (falha segura, nao envia desprotegido).
 *     - com detecções sensíveis -> mask.
 *     - sem detecções -> permit.
 */
export function decideExternalSend(
  config: ExternalSendConfig,
  detections: Detection[],
): PolicyResult {
  if (!config.enabled) {
    return { decision: 'block', reason: 'external_send_disabled' };
  }

  const hasSensitive = detections.length > 0;

  if (config.blockOnSensitive && hasSensitive) {
    return {
      decision: 'block',
      reason: 'sensitive_detected_block_on_sensitive',
    };
  }

  switch (config.defaultAction) {
    case 'block':
      return { decision: 'block', reason: 'default_action_block' };
    case 'allow':
      return { decision: 'permit', reason: 'default_action_allow' };
    case 'mask':
    default:
      if (hasSensitive) {
        if (!config.hmacKey) {
          return {
            decision: 'block',
            reason: 'hmac_key_missing_for_mask',
          };
        }
        return { decision: 'mask', reason: 'mask_sensitive_data' };
      }
      return { decision: 'permit', reason: 'no_sensitive_data' };
  }
}
