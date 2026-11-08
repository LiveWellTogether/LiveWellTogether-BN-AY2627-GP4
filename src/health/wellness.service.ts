import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { streakFrom, todayIn } from './streak.js';
import { calculateScore, METRIC_RULES, type MetricValues } from './score.js';
import { summarise, summaryWindow, type SummaryRange } from './summary.js';
import type { PreferencesDto, SaveMetricsDto } from './wellness.dto.js';

export function parseDay(value: string) {
  const date = new Date(value + 'T00:00:00.000Z');
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new BadRequestException('Invalid calendar date');
  }
  return date;
}
@Injectable()
export class WellnessService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async save(userId: string, dto: SaveMetricsDto) {
    const date = parseDay(dto.date);
    if (!dto.metrics.length && !dto.clearWeight)
      throw new BadRequestException('No metric changes supplied');
    if (
      dto.clearWeight &&
      (dto.source !== 'manual' ||
        dto.metrics.some((metric) => metric.type === 'weightKg'))
    )
      throw new BadRequestException('Invalid weight removal');
    if (new Set(dto.metrics.map((m) => m.type)).size !== dto.metrics.length)
      throw new BadRequestException('Duplicate metric type');
    for (const metric of dto.metrics) {
      const rule = METRIC_RULES[metric.type];
      if (
        !rule ||
        !Number.isFinite(metric.value) ||
        metric.value < rule.min ||
        metric.value > rule.max ||
        (rule.integer && !Number.isInteger(metric.value))
      ) {
        throw new BadRequestException(
          'Metric value is outside its allowed range',
        );
      }
    }
    for (let attempt = 0; ; attempt++) {
      try {
        await this.prisma.$transaction(
          async (tx) => {
            if (dto.clearWeight) {
              const weight = await tx.dailyMetric.findUnique({
                where: { userId_date_type: { userId, date, type: 'weightKg' } },
              });
              if (weight?.source === 'device')
                throw new ConflictException('Device weight is read-only');
              await tx.dailyMetric.deleteMany({
                where: { userId, date, type: 'weightKg', source: 'manual' },
              });
            }
            for (const metric of dto.metrics) {
              const key = { userId, date, type: metric.type };
              const existing = await tx.dailyMetric.findUnique({
                where: { userId_date_type: key },
              });
              const legacy =
                metric.type === 'steps' && !existing
                  ? await tx.dailyActivity.findUnique({
                      where: { userId_date: { userId, date } },
                    })
                  : null;
              const deviceOwned =
                existing?.source === 'device' || legacy?.source === 'device';
              if (dto.source === 'manual' && deviceOwned && !dto.overrideDevice)
                throw new ConflictException(
                  'Device data is read-only unless explicitly overridden',
                );
              if (dto.source === 'device' && existing?.manualOverride) continue;
              const data = {
                value: metric.value,
                unit: METRIC_RULES[metric.type].unit,
                source: dto.source,
                manualOverride:
                  dto.source === 'manual' &&
                  (!!dto.overrideDevice || !!existing?.manualOverride),
              };
              await tx.dailyMetric.upsert({
                where: { userId_date_type: key },
                create: { ...key, ...data },
                update: data,
              });
            }
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
        break;
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2034' &&
          attempt < 2
        )
          continue;
        throw error;
      }
    }
    return this.day(userId, dto.date);
  }

  async day(userId: string, dateString: string) {
    const date = parseDay(dateString);
    const yesterday = new Date(date.getTime() - 86400000);
    const [metrics, legacy, previous, previousLegacy, profile] =
      await Promise.all([
        this.prisma.dailyMetric.findMany({
          where: { userId, date },
          orderBy: { type: 'asc' },
        }),
        this.prisma.dailyActivity.findUnique({
          where: { userId_date: { userId, date } },
        }),
        this.prisma.dailyMetric.findMany({
          where: { userId, date: yesterday },
        }),
        this.prisma.dailyActivity.findUnique({
          where: { userId_date: { userId, date: yesterday } },
        }),
        this.prisma.profile.findUnique({ where: { userId } }),
      ]);
    const publicMetrics = metrics.map(
      ({ type, value, unit, source, manualOverride, updatedAt }) => ({
        type,
        value,
        unit,
        source,
        manualOverride,
        updatedAt,
      }),
    );
    if (!metrics.some((m) => m.type === 'steps') && legacy)
      publicMetrics.push({
        type: 'steps',
        value: legacy.steps,
        unit: 'count',
        source: legacy.source,
        manualOverride: false,
        updatedAt: legacy.updatedAt,
      });
    const values = Object.fromEntries(
      publicMetrics.map((m) => [m.type, m.value]),
    ) as MetricValues;
    const prior = Object.fromEntries(
      previous.map((m) => [m.type, m.value]),
    ) as MetricValues;
    if (prior.steps === undefined && previousLegacy)
      prior.steps = previousLegacy.steps;
    const score = calculateScore(values, profile?.stepGoal);
    const previousScore = calculateScore(prior, profile?.stepGoal);
    return {
      date: dateString,
      metrics: publicMetrics,
      score: {
        ...score,
        previous: previousScore.value,
        change:
          score.value === null || previousScore.value === null
            ? null
            : score.value - previousScore.value,
        changes: score.parts.map((part, i) => ({
          id: part.id,
          previous: previousScore.parts[i].contribution,
          current: part.contribution,
          difference: part.contribution - previousScore.parts[i].contribution,
          wasMissing: previousScore.parts[i].ratio === null,
          missing: part.ratio === null,
        })),
      },
    };
  }

  /** Check-in streak: consecutive days with any record, in the user time zone. */
  async streak(userId: string) {
    const { timeZone } = await this.preferences(userId);
    const today = todayIn(timeZone);
    const from = new Date(`${today}T00:00:00Z`);
    from.setUTCDate(from.getUTCDate() - 120);
    const rows = await this.prisma.dailyMetric.findMany({
      where: { userId, date: { gte: from } },
      select: { date: true },
      distinct: ['date'],
    });
    return streakFrom(
      rows.map((row) => row.date.toISOString().slice(0, 10)),
      today,
    );
  }

  /** Weekly or monthly step totals for the dashboard, in the user time zone. */
  async summary(userId: string, range: SummaryRange) {
    const { timeZone } = await this.preferences(userId);
    const today = todayIn(timeZone);
    const { from } = summaryWindow(range, today);
    const fromDate = new Date(`${from}T00:00:00.000Z`);
    const toDate = new Date(`${today}T00:00:00.000Z`);
    const [metrics, legacy] = await Promise.all([
      this.prisma.dailyMetric.findMany({
        where: { userId, type: 'steps', date: { gte: fromDate, lte: toDate } },
        orderBy: { date: 'asc' },
      }),
      this.prisma.dailyActivity.findMany({
        where: { userId, date: { gte: fromDate, lte: toDate } },
        orderBy: { date: 'asc' },
      }),
    ]);
    const stepsByDate = new Map<string, number>();
    for (const row of legacy)
      stepsByDate.set(row.date.toISOString().slice(0, 10), row.steps);
    for (const metric of metrics)
      stepsByDate.set(metric.date.toISOString().slice(0, 10), metric.value);
    return summarise(range, today, stepsByDate);
  }

  async preferences(userId: string) {
    return (
      (await this.prisma.userPreference.findUnique({
        where: { userId },
        select: {
          weightUnit: true,
          heightUnit: true,
          distanceUnit: true,
          timeFormat: true,
          timeZone: true,
        },
      })) ?? {
        weightUnit: 'kg',
        heightUnit: 'cm',
        distanceUnit: 'km',
        timeFormat: '24',
        timeZone: 'Asia/Hong_Kong',
      }
    );
  }
  async savePreferences(userId: string, dto: PreferencesDto) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: dto.timeZone }).format();
    } catch {
      throw new BadRequestException('Invalid IANA time zone');
    }
    return this.prisma.userPreference.upsert({
      where: { userId },
      create: { userId, ...dto },
      update: dto,
      select: {
        weightUnit: true,
        heightUnit: true,
        distanceUnit: true,
        timeFormat: true,
        timeZone: true,
      },
    });
  }
}
