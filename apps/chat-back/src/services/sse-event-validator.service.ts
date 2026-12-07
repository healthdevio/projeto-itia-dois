import { Injectable, Logger } from '@nestjs/common';
import type { ContractValidationIssue } from '../models/contract-validation.js';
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
        errorName: error instanceof Error ? 'Error' : 'UnknownError',
      }),
    );

    return {
      action: 'error',
      event: buildSafeSseErrorEvent(meta, 'Erro ao processar mensagem'),
      reason: 'stream_interrupted',
    };
  }
}
