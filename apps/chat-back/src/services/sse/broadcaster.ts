import { EventEmitter } from 'node:events';
import { Injectable } from '@nestjs/common';

export type SseConnectionId = string;

export interface SseEvent {
  type: string;
  data: unknown;
  id?: string;
}

export interface SseChannel {
  write(event: SseEvent): boolean;
  waitForDrain?(): Promise<void>;
  writeComment?(comment: string): boolean;
  close(): void;
  abort(): void;
  readonly abortSignal: AbortSignal;
  ownerId?: string;
  setOwner(userId: string): void;
}

@Injectable()
export class SseBroadcaster extends EventEmitter {
  private readonly connections = new Map<SseConnectionId, SseChannel>();

  register(id: SseConnectionId, channel: SseChannel): void {
    this.connections.set(id, channel);
    this.emit('connection', id, channel);
  }

  unregister(id: SseConnectionId): void {
    const channel = this.connections.get(id);
    if (!channel) return;
    this.connections.delete(id);
    channel.close();
    this.emit('disconnection', id);
  }

  get size(): number {
    return this.connections.size;
  }

  has(id: SseConnectionId): boolean {
    return this.connections.has(id);
  }

  get(id: SseConnectionId): SseChannel | undefined {
    return this.connections.get(id);
  }

  getOwnerId(id: SseConnectionId): string | undefined {
    return this.connections.get(id)?.ownerId;
  }

  closeAll(): void {
    for (const [id, channel] of this.connections.entries()) {
      this.connections.delete(id);
      channel.abort();
      this.emit('disconnection', id);
    }
  }
}
