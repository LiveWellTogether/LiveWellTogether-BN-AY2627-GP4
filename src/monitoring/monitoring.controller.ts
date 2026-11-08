import { Controller, Get, Inject, Res } from '@nestjs/common';
import type { Response } from 'express';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Public health endpoints for uptime checks (DV-06).
 * No guard: the uptime monitor is anonymous, and the responses hold no personal data.
 */
@Controller('health')
export class MonitoringController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** The process is up. Does not touch the database. */
  @Get('live')
  live() {
    return {
      status: 'ok',
      uptimeSeconds: Math.round(process.uptime()),
      version: process.env.npm_package_version ?? '0.0.1',
    };
  }

  /** The API can serve requests: the database answers a trivial query. */
  @Get('ready')
  async ready(@Res({ passthrough: true }) response: Response) {
    const started = Date.now();
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', database: 'up', latencyMs: Date.now() - started };
    } catch {
      response.status(503);
      return { status: 'unavailable', database: 'down' };
    }
  }
}
