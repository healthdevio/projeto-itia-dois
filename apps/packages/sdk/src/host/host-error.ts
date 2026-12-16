import type { HostErrorCode } from './contracts.js';

export class HostIntegrationError extends Error {
  constructor(
    readonly code: HostErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'HostIntegrationError';
  }
}
