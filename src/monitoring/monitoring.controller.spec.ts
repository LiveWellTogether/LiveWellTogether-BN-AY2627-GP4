import { describe, expect, it, vi } from 'vitest';
import type { Response } from 'express';
import { MonitoringController } from './monitoring.controller.js';
import type { PrismaService } from '../prisma/prisma.service.js';

function controllerWith(query: () => Promise<unknown>) {
  const prisma = { $queryRaw: vi.fn(query) } as unknown as PrismaService;
  return new MonitoringController(prisma);
}

describe('public health endpoints', () => {
  it('reports liveness without touching the database', () => {
    const controller = controllerWith(async () => [{ '?column?': 1 }]);
    const body = controller.live();
    expect(body.status).toBe('ok');
    expect(body.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(body.version).toBeTypeOf('string');
  });

  it('reports readiness when the database answers', async () => {
    const controller = controllerWith(async () => [{ '?column?': 1 }]);
    const response = { status: vi.fn() } as unknown as Response;

    const body = await controller.ready(response);

    expect(body).toMatchObject({ status: 'ok', database: 'up' });
    expect(response.status).not.toHaveBeenCalled();
  });

  it('answers 503 when the database is down', async () => {
    const controller = controllerWith(async () => {
      throw new Error('connect ECONNREFUSED');
    });
    const response = { status: vi.fn() } as unknown as Response;

    const body = await controller.ready(response);

    expect(body).toEqual({ status: 'unavailable', database: 'down' });
    expect(response.status).toHaveBeenCalledWith(503);
  });
});
