import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';

import { AppModule } from './app.module.js';
import { assertProductionSettings } from './config/production-settings.js';
import { demoConfig } from './demo/demo-config.js';
import { ErrorReporter } from './monitoring/error-reporter.js';
import { AllExceptionsFilter } from './monitoring/exception.filter.js';
import { SafeLogger } from './monitoring/safe-logger.js';

async function bootstrap() {
  // Secrets come from the host environment; refuse to start with a missing or example value.
  assertProductionSettings(process.env);
  demoConfig(); // stops here if DEMO_MODE is set on a production server
  // Every log line goes through SafeLogger, which removes emails, tokens and codes.
  const app = await NestFactory.create(AppModule, { logger: new SafeLogger() });
  app.enableShutdownHooks();
  app.useGlobalFilters(new AllExceptionsFilter(app.get(ErrorReporter)));
  // Behind the reverse proxy, so rate limits and logs use the real client IP, not the proxy.
  app.getHttpAdapter().getInstance().set('trust proxy', 1);
  // HSTS for one year. Caddy terminates TLS; helmet adds the header on every API response.
  app.use(
    helmet({
      strictTransportSecurity: { maxAge: 31536000, includeSubDomains: true },
    }),
  );
  // Reject unknown fields and wrong types before any code runs.
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  // Browsers (the web app) may only call us from these addresses. Phones are not affected by CORS.
  const origins = (process.env.CORS_ORIGINS ?? 'http://localhost:8081,http://localhost:8099').split(',');
  // While developing, also allow this PC and phones on the same network (localhost, 127.0.0.1, 192.168.x.x, 10.x.x.x).
  const devOrigin = /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+):\d+$/;
  const isDev = process.env.NODE_ENV !== 'production';
  app.enableCors({
    origin: (origin: string | undefined, callback: (error: Error | null, allow?: boolean) => void) =>
      callback(null, !origin || origins.includes(origin) || (isDev && devOrigin.test(origin))),
  });
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
