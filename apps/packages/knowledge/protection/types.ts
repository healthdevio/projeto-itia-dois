export type EmbeddingInputType = 'passage' | 'query';

/**
 * Resultado da detecção de um dado sensível.
 *
 * O campo `value` contem o valor bruto detectado e e usado apenas
 * internamente para normalizacao e calculo de HMAC. Nao deve ser
 * registrado em log nem exposto fora do modulo de protecao.
 */
export interface Detection {
  type:
    | 'cpf'
    | 'cnpj'
    | 'email'
    | 'phone'
    | 'senha'
    | 'token'
    | 'api_key'
    | 'credencial';
  /** Valor bruto detectado (sensível - uso interno apenas). */
  value: string;
  start: number;
  end: number;
  /** Categoria usada como sal no HMAC, evitando colisões entre tipos. */
  category: string;
}

/**
 * Decisao da política de envio externo.
 * - permit: texto original pode ser enviado (apenas quando explicitamente configurado).
 * - mask: texto deve ser mascarado antes do envio.
 * - block: envio deve ser bloqueado.
 */
export type ProtectionDecision = 'permit' | 'mask' | 'block';

export interface ProtectedText {
  /** Texto pronto para enviar ao provider (mascarado ou original). */
  text: string;
  decision: ProtectionDecision;
  sensitiveItemsDetected: number;
}

export interface AuditEntry {
  timestamp: string;
  provider: string;
  operation: string;
  inputType: EmbeddingInputType;
  decision: ProtectionDecision;
  sensitiveItemsDetected: number;
  executionId: string;
  errorCode?: ErrorCode;
}

export type ErrorCode =
  | 'PROTECTION_DETECTION_ERROR'
  | 'PROTECTION_NORMALIZATION_ERROR'
  | 'PROTECTION_HMAC_ERROR'
  | 'PROTECTION_MASK_ERROR'
  | 'PROTECTION_POLICY_ERROR'
  | 'PROTECTION_PROVIDER_ERROR';

export class ProtectionError extends Error {
  readonly code: ErrorCode;

  constructor(message: string, code: ErrorCode) {
    super(message);
    this.name = 'ProtectionError';
    this.code = code;
  }
}
