import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { createErrorReporter, ErrorReporter } from './error-reporter.js';
import { MonitoringController } from './monitoring.controller.js';

/** Health checks and error reporting (DV-06). */
@Module({
  imports: [PrismaModule],
  controllers: [MonitoringController],
  providers: [
    {
      provide: ErrorReporter,
      useFactory: () => createErrorReporter(),
    },
  ],
  exports: [ErrorReporter],
})
export class MonitoringModule {}
