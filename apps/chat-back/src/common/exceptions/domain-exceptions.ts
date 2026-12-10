import type { ContractValidationIssue } from '../../models/contract-validation.js';
import type { OwnerError } from '../../services/sse/sse.service.js';

export class InvalidChatResponseError extends Error {
  constructor(
    readonly issues: ContractValidationIssue[],
    readonly userId: string,
    readonly requestIdLength: number,
  ) {
    super('Erro interno ao formatar resposta do chat');
    this.name = 'InvalidChatResponseError';
  }
}

export class SseConnectionAccessError extends Error {
  readonly code: OwnerError['code'];

  constructor(code: OwnerError['code']) {
    super(
      code === 'CONNECTION_NOT_OWNER'
        ? 'Conexão SSE não pertence a este usuário'
        : 'Conexão SSE não encontrada ou já encerrada',
    );
    this.name = 'SseConnectionAccessError';
    this.code = code;
  }
}

export class HealthCheckFailedError extends Error {
  constructor(readonly reason: string) {
    super(`Health check falhou: ${reason}`);
    this.name = 'HealthCheckFailedError';
  }
}
