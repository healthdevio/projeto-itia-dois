export type ChatOmniaErrorCode =
  | 'CONFIGURATION'
  | 'AUTHENTICATION'
  | 'VALIDATION'
  | 'HTTP'
  | 'NETWORK'
  | 'INVALID_RESPONSE'
  | 'STREAM'
  | 'PARSING'
  | 'CANCELED';

export class ChatOmniaError extends Error {
  readonly code: ChatOmniaErrorCode;
  readonly status?: number;
  readonly requestId?: string;

  constructor(
    message: string,
    options: {
      code: ChatOmniaErrorCode;
      status?: number;
      requestId?: string;
      cause?: unknown;
    },
  ) {
    super(message, { cause: options.cause });
    this.name = 'ChatOmniaError';
    this.code = options.code;
    this.status = options.status;
    this.requestId = options.requestId;
  }
}
