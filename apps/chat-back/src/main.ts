import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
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
      'X-Omnia-Tenant-Token',
      'X-Omnia-Agent-Id',
      'X-Omnia-Parent-Origin',
      'X-Omnia-System',
      'Idempotency-Key',
      'X-Knowledge-Host',
      'X-Replace-Document',
    ],
    exposedHeaders: ['X-Request-Id'],
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  const gateway = Boolean(process.env.HOST_GATEWAY_ID?.trim());
  const builder = new DocumentBuilder()
    .setTitle('Chat Omnia API')
    .setDescription(
      gateway
        ? 'Core dedicado ao backend autenticado do Host. As rotas de chat exigem Bearer de serviço, X-Omnia-Subject e X-Omnia-Session. X-Omnia-Tenant é opcional. Não insira segredos no navegador.'
        : 'Documentação oficial dos endpoints e recursos disponibilizados pela API do Chat Omnia. A identidade é mantida por cookie de sessão próprio omnia_sid, assinado pelo servidor, HttpOnly e SameSite=Lax; em produção também usa Secure. O servidor emite uma sessão quando não recebe um cookie válido. O cookie é opcional para acessar a API, mas mantém a identidade entre requisições. Não é necessário enviar token Bearer.',
    )
    .setVersion('1.0.0');
  const openApiConfig = gateway
    ? builder
        .addBearerAuth(undefined, 'gateway')
        .addSecurityRequirements('gateway')
        .build()
    : builder
        .addCookieAuth('omnia_sid', { type: 'apiKey', in: 'cookie' }, 'sessao')
        .addSecurityRequirements('sessao')
        .addSecurityRequirements({})
        .build();
  const openApiDocument = SwaggerModule.createDocument(app, openApiConfig);
  SwaggerModule.setup('api/docs', app, openApiDocument, {
    jsonDocumentUrl: 'api/docs-json',
    swaggerOptions: { withCredentials: true },
  });
  app.enableShutdownHooks();
  const port = Number(process.env.CORE_PORT || process.env.PORT || 3000);
  const host = process.env.CORE_HOST?.trim() || '0.0.0.0';
  await app.listen(port, host);
  console.log(`[Core] Servidor Nest rodando em http://${host}:${port}`);
}
await bootstrap();
