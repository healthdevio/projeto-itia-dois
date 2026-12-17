import { Injectable } from '@nestjs/common';
import { checkDatabase } from '../../db/client.js';
import { HealthCheckFailedError } from '../../common/exceptions/domain-exceptions.js';
import { assertDeploymentContextBudget } from '../ai/limits.js';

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
    if (
      (process.env.AI_PROVIDER ?? 'nvidia').trim().toLowerCase() === 'nvidia'
    ) {
      if (!process.env.NVIDIA_API_KEY?.trim()) {
        throw new HealthCheckFailedError('provider_api_key_missing');
      }
      try {
        const rawMaxTokens = process.env.NVIDIA_MAX_TOKENS?.trim();
        const requestedOutputTokens = rawMaxTokens
          ? Number(rawMaxTokens)
          : 4000;
        if (
          !Number.isSafeInteger(requestedOutputTokens) ||
          requestedOutputTokens <= 0
        ) {
          throw new HealthCheckFailedError('invalid_configuration');
        }
        assertDeploymentContextBudget(
          [],
          process.env,
          'NVIDIA',
          requestedOutputTokens,
          'nvidia-chat-template',
        );
      } catch (error) {
        if (error instanceof HealthCheckFailedError) throw error;
        const code =
          error &&
          typeof error === 'object' &&
          'code' in error &&
          typeof error.code === 'string'
            ? error.code
            : 'ai_configuration_invalid';
        throw new HealthCheckFailedError(code);
      }
    }
    return { status: 'pass' };
  }

  getLiveness(): { status: 'ok' } {
    return { status: 'ok' };
  }
}
