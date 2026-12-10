import { Injectable } from '@nestjs/common';
import { checkDatabase } from '../../db/client.js';
import { HealthCheckFailedError } from '../../common/exceptions/domain-exceptions.js';

export interface HealthStatus {
  status: 'ok' | 'degraded';
  service: string;
  database: 'up' | 'down';
  timestamp: string;
}

@Injectable()
export class HealthService {
  async getStatus(): Promise<HealthStatus> {
    const databaseUp = await checkDatabase();
    return {
      status: databaseUp ? 'ok' : 'degraded',
      service: 'chat-ai-core',
      database: databaseUp ? 'up' : 'down',
      timestamp: new Date().toISOString(),
    };
  }

  async assertReady(): Promise<{ status: 'pass' }> {
    const databaseUp = await checkDatabase();
    if (!databaseUp) {
      throw new HealthCheckFailedError('database_down');
    }
    return { status: 'pass' };
  }

  getLiveness(): { status: 'ok' } {
    return { status: 'ok' };
  }
}
