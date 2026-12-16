import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const corsOrigins = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    allowedHeaders: [
      'Authorization',
      'Content-Type',
      'X-Request-Id',
      'Last-Event-ID',
    ],
    exposedHeaders: ['X-Request-Id'],
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  app.enableShutdownHooks();
  const port = Number(process.env.CORE_PORT || process.env.PORT || 3000);
  const host = process.env.CORE_HOST?.trim() || '0.0.0.0';
  await app.listen(port, host);
  console.log(`[Core] Servidor Nest rodando em http://${host}:${port}`);
}
await bootstrap();
