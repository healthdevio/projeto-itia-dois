import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { ApiResponse } from '../../models/api-response.js';
import { ContractValidationError } from '../../models/contract-validation.js';
import { HostIntegrationError } from '../../models/host-integration.js';
import { AIError, isAbortError } from '../../services/ai/error.js';
import {
  hostErrorHttpStatus,
  hostErrorMessage,
} from '../../services/host/host-error-response.js';
import { sanitizeForLog } from '../../utils/sanitize-for-log.js';
import {
  HealthCheckFailedError,
  InvalidChatResponseError,
  SseConnectionAccessError,
} from '../exceptions/domain-exceptions.js';

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Drizzle wraps driver errors. Never log the query, parameters or raw message.
function causeCode(error: unknown): string | undefined {
  let current = error;
  for (let depth = 0; depth < 6 && isObjectRecord(current); depth++) {
    const code = current.code;
    if (
      typeof code === 'string' &&
      /^(?:[0-9A-Z]{5}|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|EHOSTUNREACH|ENETUNREACH)$/.test(
        code,
      )
    ) {
      return code;
    }
    current = current.cause;
  }
  return undefined;
}

function extractHttpExceptionMessage(exception: HttpException): string {
  const payload = exception.getResponse();

  if (typeof payload === 'string' && payload.trim().length > 0) {
    return payload;
  }

  if (isObjectRecord(payload)) {
    if (typeof payload.error === 'string' && payload.success === false) {
      return payload.error;
    }

    if (Array.isArray(payload.message)) {
      const messages = payload.message.filter(
        (item): item is string =>
          typeof item === 'string' && item.trim().length > 0,
      );
      if (messages.length > 0) {
        return messages.join('; ');
      }
    }

    if (
      typeof payload.message === 'string' &&
      payload.message.trim().length > 0
    ) {
      return payload.message;
    }
  }

  return 'Requisição inválida';
}

function isMalformedJsonError(exception: unknown): boolean {
  if (!(exception instanceof SyntaxError)) {
    return false;
  }
  const status = (exception as { status?: unknown }).status;
  return status === HttpStatus.BAD_REQUEST;
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request =
      typeof ctx.getRequest === 'function'
        ? ctx.getRequest<Request | undefined>()
        : undefined;

    if (response.headersSent || response.writableEnded) {
      return;
    }

    if (exception instanceof ContractValidationError) {
      const body: ApiResponse = {
        success: false,
        error: exception.message,
      };
      response.status(HttpStatus.BAD_REQUEST).json(body);
      return;
    }

    if (isMalformedJsonError(exception)) {
      const body: ApiResponse = {
        success: false,
        error: 'Corpo da requisição inválido',
      };
      response.status(HttpStatus.BAD_REQUEST).json(body);
      return;
    }

    if (exception instanceof SseConnectionAccessError) {
      const status =
        exception.code === 'CONNECTION_NOT_OWNER'
          ? HttpStatus.FORBIDDEN
          : HttpStatus.NOT_FOUND;
      const body: ApiResponse = {
        success: false,
        error: exception.message,
      };
      response.status(status).json(body);
      return;
    }

    if (isAbortError(exception)) {
      const responseRequestId = response.getHeader?.('x-request-id');
      const rawRequestId =
        typeof responseRequestId === 'string'
          ? responseRequestId
          : Array.isArray(responseRequestId)
            ? responseRequestId[0]
            : request?.header?.('x-request-id');
      this.logger.warn(
        JSON.stringify({
          event: 'http.request_aborted',
          path: sanitizeForLog(request?.url ?? ''),
          requestId: rawRequestId ? sanitizeForLog(rawRequestId) : undefined,
        }),
      );
      const body: ApiResponse = {
        success: false,
        error: 'Requisição cancelada pelo cliente',
      };
      response.status(499).json(body);
      return;
    }

    if (exception instanceof HostIntegrationError) {
      this.logger.error(
        JSON.stringify({
          event: 'host.integration_error',
          code: sanitizeForLog(exception.code),
        }),
      );
      const body: ApiResponse = {
        success: false,
        error: hostErrorMessage(exception),
      };
      response.status(hostErrorHttpStatus(exception)).json(body);
      return;
    }

    if (exception instanceof AIError) {
      this.logger.error(
        JSON.stringify({
          event: 'ai.provider_error',
          status: exception.status ?? null,
          code: exception.code ? sanitizeForLog(exception.code) : null,
          message: sanitizeForLog(exception.message),
        }),
      );
      const body: ApiResponse = {
        success: false,
        error: exception.message,
      };
      response.status(HttpStatus.BAD_GATEWAY).json(body);
      return;
    }

    if (exception instanceof InvalidChatResponseError) {
      this.logger.error(
        JSON.stringify({
          event: 'chat.invalid_response',
          userId: sanitizeForLog(exception.userId),
          requestIdLength: exception.requestIdLength,
          issues: exception.issues,
        }),
      );
      const body: ApiResponse = {
        success: false,
        error: exception.message,
      };
      response.status(HttpStatus.INTERNAL_SERVER_ERROR).json(body);
      return;
    }

    if (exception instanceof HealthCheckFailedError) {
      response
        .status(HttpStatus.SERVICE_UNAVAILABLE)
        .json({ status: 'fail', reason: exception.reason });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
        this.logger.error(
          JSON.stringify({
            event: 'http.internal_exception',
            status,
            errorName: sanitizeForLog(exception.name),
          }),
        );
        const body: ApiResponse = {
          success: false,
          error: 'Erro interno do servidor',
        };
        response.status(status).json(body);
        return;
      }

      const body: ApiResponse = {
        success: false,
        error: extractHttpExceptionMessage(exception),
      };
      response.status(status).json(body);
      return;
    }

    this.logger.error(
      JSON.stringify({
        event: 'http.unhandled_exception',
        method: sanitizeForLog(request?.method ?? ''),
        route: sanitizeForLog(request?.route?.path ?? 'unmatched'),
        causeCode: causeCode(exception),
        errorName:
          exception instanceof Error
            ? sanitizeForLog(exception.name)
            : 'UnknownError',
      }),
    );
    const body: ApiResponse = {
      success: false,
      error: 'Erro interno do servidor',
    };
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json(body);
  }
}
