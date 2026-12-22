import { detectSensitiveData, maskText } from './data-protection.js';
import {
  loadExternalSendConfig,
  decideExternalSend,
  type ExternalSendConfig,
} from './external-send-policy.js';
import { logEmbeddingProtection } from './audit-log.js';
import type {
  AuditEntry,
  EmbeddingInputType,
  ProtectedText,
  ProtectionDecision,
} from './types.js';
import { ProtectionError } from './types.js';

export { ProtectionError };

/**
 * Porta de entrada unica para protecao de texto antes do envio a um
 * provider externo de embeddings.
 *
 * Fluxo:
 * 1. Detecta dados sensíveis no texto.
 * 2. Aplica a política de envio externo (permit / mask / block).
 * 3. Se block ou qualquer etapa falhar -> lança erro, SEM retorno de texto original.
 * 4. Se mask -> aplica mascara HMAC determinística.
 * 5. Se permit -> retorna o texto original (configuracao explícita de allow).
 *
 * Essa funcao e síncrona. O chamador (generateEmbedding) so prossegue para
 * a chamada de rede apos a protecao ser bem-sucedida.
 *
 * Documentos e consultas usam exatamente essa mesma funcao, garantindo
 * normalização e mascara consistentes entre indexação e busca.
 */
export function protectEmbeddingInput(
  text: string,
  inputType: EmbeddingInputType = 'passage',
  env: NodeJS.ProcessEnv = process.env,
): ProtectedText {
  const executionId = crypto.randomUUID();
  const timestamp = new Date().toISOString();

  let sensitiveItemsDetected = 0;

  try {
    const config: ExternalSendConfig = loadExternalSendConfig(env);

    // Etapa 1: detecção. Qualquer falha aqui bloqueia o envio.
    const detections = detectSensitiveData(text);
    sensitiveItemsDetected = detections.length;

    // Etapa 2: decisão da política.
    const policy = decideExternalSend(config, detections);

    if (policy.decision === 'block') {
      // Falha segura: bloqueia o envio, nunca retorna texto original.
      throw new ProtectionError(
        `Envio de embedding bloqueado pela política: ${policy.reason}`,
        'PROTECTION_POLICY_ERROR',
      );
    }

    let protectedText: string;

    if (policy.decision === 'mask') {
      // Etapa 3: mascaramento. A chave HMAC é obrigatória nesse modo.
      const hmacKey = config.hmacKey;
      if (!hmacKey) {
        throw new ProtectionError(
          'Chave HMAC ausente para mascaramento de dados sensíveis.',
          'PROTECTION_HMAC_ERROR',
        );
      }
      protectedText = maskText(text, detections, hmacKey);
    } else {
      // permit: texto original enviado (configuração explícita de allow).
      protectedText = text;
    }

    // Auditoria de sucesso (somente metadados operacionais).
    if (config.auditEnabled) {
      logEmbeddingProtection({
        timestamp,
        provider:
          env.EMBEDDING_PROVIDER?.trim() === 'ollama' ? 'ollama' : 'nvidia',
        operation: 'generateEmbedding',
        inputType,
        decision: policy.decision,
        sensitiveItemsDetected,
        executionId,
      });
    }

    return {
      text: protectedText,
      decision: policy.decision,
      sensitiveItemsDetected,
    };
  } catch (error) {
    // Falha segura: qualquer exceção na detecção, normalização, HMAC,
    // máscara ou política impede o envio. Nunca retorna texto original.
    const errorCode =
      error instanceof Error && 'code' in error
        ? (error as { code: string }).code
        : 'PROTECTION_MASK_ERROR';

    if (env.EMBEDDING_PROTECTION_AUDIT_ENABLED !== 'false') {
      logEmbeddingProtection({
        timestamp,
        provider:
          env.EMBEDDING_PROVIDER?.trim() === 'ollama' ? 'ollama' : 'nvidia',
        operation: 'generateEmbedding',
        inputType,
        decision: 'block',
        sensitiveItemsDetected,
        executionId,
        errorCode: errorCode as AuditEntry['errorCode'],
      });
    }

    throw error;
  }
}
