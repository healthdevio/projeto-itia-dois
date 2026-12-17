import { Injectable, Logger } from '@nestjs/common';
import type { ContractValidationIssue } from '../models/contract-validation.js';
import { AIError } from './ai/error.js';
import {
  buildSafeSseErrorEvent,
  validateSseEvent,
  type SSEEvent,
  type SseErrorMetadata,
} from '../models/sse-events.js';
import { sanitizeForLog } from '../utils/sanitize-for-log.js';

export type StreamEventDecision =
  | { action: 'emit'; event: SSEEvent }
  | {
      action: 'error';
      event: SSEEvent;
      reason: string;
      issues?: ContractValidationIssue[];
    };

function safeFailureMessage(error: unknown): string {
  if (!(error instanceof AIError)) return 'Erro ao processar mensagem';
  if (
    error.code === 'context_budget_unverified' ||
    error.code === 'invalid_configuration' ||
    error.code === 'invalid_context_budget' ||
    error.code === 'reasoning_transport_unsupported'
  ) {
    return 'A configuração do serviço de IA está incompleta. Tente novamente mais tarde ou contate o suporte.';
  }
  if (error.code === 'context_budget_exceeded') {
    return 'O conteúdo excede o limite de contexto permitido. Reduza o conteúdo e tente novamente.';
  }
  if (
    error.code === 'network' ||
    error.code === 'timeout' ||
    error.code === 'idle_timeout' ||
    error.status === 429 ||
    (error.status !== undefined && error.status >= 500)
  ) {
    return 'O serviço de IA está temporariamente indisponível. Tente novamente.';
  }
  return 'Erro ao processar mensagem';
}

@Injectable()
export class SseEventValidatorService {
  private readonly logger = new Logger(SseEventValidatorService.name);

  validateOutgoing(
    candidate: unknown,
    meta: SseErrorMetadata,
  ): StreamEventDecision {
    const result = validateSseEvent(candidate);
    if (result.ok) {
      return { action: 'emit', event: result.data };
    }

    this.logger.warn(
      JSON.stringify({
        event: 'sse.validator.invalid_event_blocked',
        requestId: sanitizeForLog(meta.request_id),
        issueCount: result.issues.length,
      }),
    );

    return {
      action: 'error',
      event: buildSafeSseErrorEvent(meta),
      reason: 'invalid_sse_event',
      issues: result.issues,
    };
  }

  handleStreamFailure(
    error: unknown,
    meta: SseErrorMetadata,
  ): StreamEventDecision {
    this.logger.error(
      JSON.stringify({
        event: 'sse.validator.stream_failure',
        requestId: sanitizeForLog(meta.request_id),
        errorName: error instanceof Error ? error.name : 'UnknownError',
        aiCode: error instanceof AIError ? error.code : undefined,
        httpStatus: error instanceof AIError ? error.status : undefined,
      }),
    );

    return {
      action: 'error',
      event: buildSafeSseErrorEvent(meta, safeFailureMessage(error)),
      reason: 'stream_interrupted',
    };
  }
}
