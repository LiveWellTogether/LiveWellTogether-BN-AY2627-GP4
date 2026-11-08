import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ErrorReporter } from './error-reporter.js';

/**
 * Logs every failed request and reports server errors (DV-06).
 * Only method, path, status and the error text are logged: never the body or headers,
 * because they carry tokens, codes and health values.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(private readonly reporter: ErrorReporter) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<Request>();
    const response = context.getResponse<Response>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;
    const error = exception instanceof Error ? exception : new Error(String(exception));
    const requestId = (request as Request & { id?: string }).id;
    const detail = {
      method: request.method,
      path: request.path,
      status,
      requestId,
    };

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `${detail.method} ${detail.path} -> ${status}: ${error.message}`,
        error.stack,
      );
      this.reporter.report(error, detail);
    } else {
      // Client mistakes are logged without their message: it can echo an email or a code.
      this.logger.warn(`${detail.method} ${detail.path} -> ${status}`);
    }

    const body =
      exception instanceof HttpException
        ? exception.getResponse()
        : { statusCode: status, message: 'Internal server error' };
    response.status(status).json(body);
  }
}
