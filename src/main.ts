import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';

import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.use(helmet());
  // Reject unknown fields and wrong types before any code runs.
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  // Browsers (the web app) may only call us from these addresses. Phones are not affected by CORS.
  const origins = (process.env.CORS_ORIGINS ?? 'http://localhost:8081,http://localhost:8099').split(',');
  app.enableCors({ origin: origins });
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
