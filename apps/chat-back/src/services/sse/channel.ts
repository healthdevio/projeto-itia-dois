import type { Response } from 'express';
import type { SseChannel, SseEvent } from './broadcaster.js';

export interface SseResponseChannelOptions {
  requestId?: string;
  heartbeatIntervalMs?: number;
}

export const DEFAULT_SSE_HEARTBEAT_INTERVAL_MS = 15_000;

function sanitizeSingleLine(value: string): string {
  return value.replace(/[\r\n]+/g, '');
}

export class SseResponseChannel implements SseChannel {
  private readonly response: Response;
  private closed = false;
  private needsDrain = false;
  private readonly controller = new AbortController();
  private userId: string | undefined;
  private heartbeatTimer: ReturnType<typeof setInterval> | undefined;

  private readonly handleClose = () => {
    this.close();
  };

  private readonly handleError = () => {
    this.close();
  };

  constructor(response: Response, options: SseResponseChannelOptions = {}) {
    this.response = response;

    const headers: Record<string, string> = {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    };

    const requestId = options.requestId
      ? sanitizeSingleLine(options.requestId.trim()).slice(0, 128)
      : '';
    if (requestId) {
      headers['X-Request-Id'] = requestId;
    }

    this.response.writeHead(200, headers);
    this.response.flushHeaders?.();

    this.response.on('close', this.handleClose);
    this.response.on('error', this.handleError);

    const heartbeatIntervalMs =
      options.heartbeatIntervalMs ?? DEFAULT_SSE_HEARTBEAT_INTERVAL_MS;
    if (heartbeatIntervalMs > 0) {
      this.heartbeatTimer = setInterval(() => {
        this.writeComment('keep-alive');
      }, heartbeatIntervalMs);
      this.heartbeatTimer.unref?.();
    }
  }

  get abortSignal(): AbortSignal {
    return this.controller.signal;
  }

  get ownerId(): string | undefined {
    return this.userId;
  }

  setOwner(userId: string): void {
    this.userId = userId;
  }

  write(event: SseEvent): boolean {
    if (this.closed || this.controller.signal.aborted) return false;

    const chunks: string[] = [];
    if (event.id) {
      const safeId = sanitizeSingleLine(event.id);
      if (safeId) chunks.push(`id: ${safeId}\n`);
    }

    const safeType = sanitizeSingleLine(event.type);
    chunks.push(`event: ${safeType}\n`);

    const serialized = JSON.stringify(event.data) ?? 'null';
    for (const line of serialized.split(/\r\n|\r|\n/)) {
      chunks.push(`data: ${line}\n`);
    }
    chunks.push('\n');

    try {
      this.needsDrain =
        this.needsDrain || !this.response.write(chunks.join(''));
      return true;
    } catch {
      this.close();
      return false;
    }
  }

  waitForDrain(): Promise<void> {
    if (!this.needsDrain || this.closed) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        this.response.off?.('drain', handleDrain);
        this.response.off?.('close', handleClose);
        this.controller.signal.removeEventListener('abort', handleAbort);
      };
      const handleDrain = () => {
        this.needsDrain = false;
        cleanup();
        resolve();
      };
      const handleClose = () => {
        cleanup();
        reject(new Error('Conexão SSE encerrada durante a transmissão'));
      };
      const handleAbort = () => {
        cleanup();
        reject(new Error('Conexão SSE cancelada durante a transmissão'));
      };
      this.response.once('drain', handleDrain);
      this.response.once('close', handleClose);
      this.controller.signal.addEventListener('abort', handleAbort, {
        once: true,
      });
      if (this.closed || this.controller.signal.aborted) handleAbort();
    });
  }

  writeComment(comment: string): boolean {
    if (this.closed || this.controller.signal.aborted) return false;
    const safeComment = comment.replace(/[\r\n]+/g, ' ');
    try {
      this.needsDrain =
        this.needsDrain || !this.response.write(`: ${safeComment}\n\n`);
      return true;
    } catch {
      this.close();
      return false;
    }
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
    }

    this.response.off?.('close', this.handleClose);
    this.response.off?.('error', this.handleError);

    this.controller.abort();

    try {
      if (!this.response.writableEnded) {
        this.response.end();
      }
    } catch {}
  }

  abort(): void {
    this.close();
  }
}
