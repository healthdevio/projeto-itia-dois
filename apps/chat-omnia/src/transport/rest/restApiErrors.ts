export type RestApiErrorCode = 'http' | 'network' | 'timeout';

export class RestApiError extends Error {
  readonly status: number;
  readonly requestId: string | null;
  readonly code: RestApiErrorCode;

  constructor(
    message: string,
    status: number,
    requestId: string | null = null,
    code: RestApiErrorCode = 'http',
    cause?: unknown,
  ) {
    super(message, { cause });
    this.name = 'RestApiError';
    this.status = status;
    this.requestId = requestId;
    this.code = code;
  }
}

export class SseProtocolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SseProtocolError';
  }
}

export class SseMessageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SseMessageError';
  }
}
