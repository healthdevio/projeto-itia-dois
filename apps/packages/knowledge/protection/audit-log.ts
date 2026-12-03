import type { AuditEntry, ErrorCode } from './types.js';

/**
 * Registra uma entrada de auditoria operacional para operacoes de
 * geração de embedding.
 *
 * Regra de seguranca: somente metadados operacionais sao registrados.
 * Nunca registrar:
 * - texto original
 * - texto mascarado completo
 * - senhas, tokens, chaves de API
 * - valores detectados
 * - mensagens de excecao brutas (usar codigo de erro controlado)
 *
 * O padrao de log segue o uso existente no pacote Knowledge
 * (console.error com objeto JSON), sem conteudo sensível.
 */
export function logEmbeddingProtection(entry: AuditEntry): void {
  const logEntry: Record<string, unknown> = {
    timestamp: entry.timestamp,
    provider: entry.provider,
    operation: entry.operation,
    inputType: entry.inputType,
    decision: entry.decision,
    sensitiveItemsDetected: entry.sensitiveItemsDetected,
    executionId: entry.executionId,
  };

  if (entry.errorCode) {
    logEntry.errorCode = entry.errorCode;
  }

  console.error(JSON.stringify(logEntry));
}
