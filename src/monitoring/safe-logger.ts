import { ConsoleLogger } from '@nestjs/common';
import { scrub } from './redact.js';

/**
 * Nest logger that scrubs every message and stack before it reaches stdout.
 * Registered in main.ts, so framework logs and our own Logger calls are both covered.
 */
export class SafeLogger extends ConsoleLogger {
  override log(message: unknown, context?: string): void {
    super.log(scrub(message), context);
  }

  override warn(message: unknown, context?: string): void {
    super.warn(scrub(message), context);
  }

  override error(message: unknown, stack?: string, context?: string): void {
    super.error(scrub(message), stack ? scrub(stack) : undefined, context);
  }

  override debug(message: unknown, context?: string): void {
    super.debug(scrub(message), context);
  }

  override verbose(message: unknown, context?: string): void {
    super.verbose(scrub(message), context);
  }
}
