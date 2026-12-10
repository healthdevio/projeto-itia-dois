import { Controller, Get, Inject } from '@nestjs/common';
import {
  HealthService,
  type HealthStatus,
} from '../services/health/health.service.js';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(HealthService) private readonly healthService: HealthService,
  ) {}

  @Get()
  status(): Promise<HealthStatus> {
    return this.healthService.getStatus();
  }

  @Get('ready')
  ready(): Promise<{ status: 'pass' }> {
    return this.healthService.assertReady();
  }

  @Get('live')
  live(): { status: 'ok' } {
    return this.healthService.getLiveness();
  }
}
