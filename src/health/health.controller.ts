import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Type } from 'class-transformer';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  Matches,
  ValidateNested,
} from 'class-validator';

import { JwtAuthGuard, type AuthedRequest } from '../auth/jwt-auth.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DailyEntryDto } from '../users/users.dto.js';
import { WellnessService, parseDay } from './wellness.service.js';

class UploadDailyDto {
  @IsArray()
  @ArrayMaxSize(366)
  @ValidateNested({ each: true })
  @Type(() => DailyEntryDto)
  entries!: DailyEntryDto[];
}

class RangeQuery {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
}

const utcDate = (value: string) => new Date(`${value}T00:00:00.000Z`);

/** Daily step summaries uploaded by the app. One row per user and day, so uploading again is safe. */
@ApiTags('health')
@ApiBearerAuth('access-token')
@Controller('health')
@UseGuards(JwtAuthGuard)
export class HealthController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WellnessService) private readonly wellness: WellnessService,
  ) {}

  @Put('daily')
  async upload(@Req() request: AuthedRequest, @Body() dto: UploadDailyDto) {
    // Validate the entire batch before writing. Keep the legacy endpoint compatible.
    dto.entries.forEach((entry) => parseDay(entry.date));
    for (const entry of dto.entries)
      await this.wellness.save(request.userId, {
        date: entry.date,
        source: 'device',
        metrics: [
          { type: 'steps', value: entry.steps },
          // Also a daily metric, so the daily log can show the distance next to the steps.
          ...(entry.distanceM !== undefined
            ? [{ type: 'distanceM' as const, value: entry.distanceM }]
            : []),
        ],
      });
    await this.prisma.$transaction(
      dto.entries.map((entry) =>
        this.prisma.dailyActivity.upsert({
          where: {
            userId_date: { userId: request.userId, date: utcDate(entry.date) },
          },
          update: {
            steps: entry.steps,
            distanceM: entry.distanceM,
            source: 'device',
          },
          create: {
            userId: request.userId,
            date: utcDate(entry.date),
            steps: entry.steps,
            distanceM: entry.distanceM,
            source: 'device',
          },
        }),
      ),
    );
    return { saved: dto.entries.length };
  }

  @Get('daily')
  async list(@Req() request: AuthedRequest, @Query() query: RangeQuery) {
    if (query.from) parseDay(query.from);
    if (query.to) parseDay(query.to);
    const rows = await this.prisma.dailyActivity.findMany({
      where: {
        userId: request.userId,
        date: {
          gte: query.from ? utcDate(query.from) : undefined,
          lte: query.to ? utcDate(query.to) : undefined,
        },
      },
      orderBy: { date: 'asc' },
      take: 400,
    });
    const metrics = await this.prisma.dailyMetric.findMany({
      where: {
        userId: request.userId,
        type: 'steps',
        date: {
          gte: query.from ? utcDate(query.from) : undefined,
          lte: query.to ? utcDate(query.to) : undefined,
        },
      },
      orderBy: { date: 'asc' },
      take: 400,
    });
    const merged = new Map(
      rows.map((row) => [
        row.date.toISOString().slice(0, 10),
        {
          date: row.date.toISOString().slice(0, 10),
          steps: row.steps,
          distanceM: row.distanceM,
          source: row.source,
          updatedAt: row.updatedAt,
        },
      ]),
    );
    for (const metric of metrics)
      merged.set(metric.date.toISOString().slice(0, 10), {
        date: metric.date.toISOString().slice(0, 10),
        steps: metric.value,
        distanceM:
          metric.source === 'device'
            ? (merged.get(metric.date.toISOString().slice(0, 10))?.distanceM ??
              null)
            : null,
        source: metric.source,
        updatedAt: metric.updatedAt,
      });
    return [...merged.values()].sort((a, b) => a.date.localeCompare(b.date));
  }

  @Get('calendar')
  async calendar(@Req() request: AuthedRequest, @Query() query: RangeQuery) {
    if (!query.from || !query.to)
      throw new BadRequestException('from and to are required');
    const from = parseDay(query.from),
      to = parseDay(query.to);
    const span = (to.getTime() - from.getTime()) / 86400000;
    if (span < 0 || span > 61)
      throw new BadRequestException('Range must be 1 to 62 days');
    const where = { userId: request.userId, date: { gte: from, lte: to } };
    const [metrics, legacy] = await Promise.all([
      this.prisma.dailyMetric.findMany({
        where,
        select: { date: true },
        distinct: ['date'],
      }),
      this.prisma.dailyActivity.findMany({ where, select: { date: true } }),
    ]);
    return {
      dates: [
        ...new Set(
          [...metrics, ...legacy].map((row) =>
            row.date.toISOString().slice(0, 10),
          ),
        ),
      ].sort(),
    };
  }

  /** Full recorded history for progress; never substitute steps for workout sessions. */
  @Get('progress')
  async progress(@Req() request: AuthedRequest, @Query() query: RangeQuery) {
    if (query.from) parseDay(query.from);
    if (query.to) parseDay(query.to);
    const where = {
      userId: request.userId,
      date: {
        gte: query.from ? utcDate(query.from) : undefined,
        lte: query.to ? utcDate(query.to) : undefined,
      },
    };
    const [legacy, metrics] = await Promise.all([
      this.prisma.dailyActivity.findMany({ where, orderBy: { date: 'asc' } }),
      this.prisma.dailyMetric.findMany({
        where: { ...where, type: { in: ['steps', 'activeMinutes'] } },
        orderBy: { date: 'asc' },
      }),
    ]);
    const days = new Map<
      string,
      { date: string; steps: number | null; activeMinutes: number | null }
    >();
    for (const row of legacy) {
      const date = row.date.toISOString().slice(0, 10);
      days.set(date, { date, steps: row.steps, activeMinutes: null });
    }
    for (const metric of metrics) {
      const date = metric.date.toISOString().slice(0, 10);
      const row = days.get(date) ?? { date, steps: null, activeMinutes: null };
      if (metric.type === 'steps') row.steps = metric.value;
      if (metric.type === 'activeMinutes') row.activeMinutes = metric.value;
      days.set(date, row);
    }
    return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
  }
}
