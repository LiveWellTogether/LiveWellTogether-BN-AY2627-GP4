import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { ArgumentsHost } from '@nestjs/common';
import { AllExceptionsFilter } from './exception.filter.js';
import { ErrorReporter } from './error-reporter.js';

function hostFor(request: Record<string, unknown>) {
  const response = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const host = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;
  return { host, response };
}

function reporter() {
  const report = vi.fn();
  return { reporter: { report } as unknown as ErrorReporter, report };
}

describe('exception filter', () => {
  it('reports server errors with request metadata only', () => {
    const { reporter: fake, report } = reporter();
    const filter = new AllExceptionsFilter(fake);
    const { host, response } = hostFor({
      method: 'POST',
      path: '/health/metrics',
      id: 'req-1',
    });

    filter.catch(new Error('database is down'), host);

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      statusCode: 500,
      message: 'Internal server error',
    });
    expect(report).toHaveBeenCalledTimes(1);
    const [error, detail] = report.mock.calls[0];
    expect(error.message).toBe('database is down');
    expect(detail).toEqual({
      method: 'POST',
      path: '/health/metrics',
      status: 500,
      requestId: 'req-1',
    });
    expect(JSON.stringify(detail)).not.toMatch(/weight|mood|water/i);
  });

  it('does not report client mistakes', () => {
    const { reporter: fake, report } = reporter();
    const filter = new AllExceptionsFilter(fake);
    const { host, response } = hostFor({ method: 'GET', path: '/me' });

    filter.catch(new NotFoundException('no profile'), host);

    expect(response.status).toHaveBeenCalledWith(404);
    expect(report).not.toHaveBeenCalled();
  });

  it('keeps the validation response body', () => {
    const { reporter: fake } = reporter();
    const filter = new AllExceptionsFilter(fake);
    const { host, response } = hostFor({ method: 'PUT', path: '/me/profile' });

    filter.catch(
      new BadRequestException({ statusCode: 400, message: ['heightCm must be a number'] }),
      host,
    );

    expect(response.status).toHaveBeenCalledWith(400);
    expect(response.json).toHaveBeenCalledWith({
      statusCode: 400,
      message: ['heightCm must be a number'],
    });
  });
});
