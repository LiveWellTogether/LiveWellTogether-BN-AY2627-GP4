import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AiReport } from '@prisma/client';
import { isDemoEmail } from '../demo/demo-config.js';
import { todayIn } from '../health/streak.js';
import { WellnessService } from '../health/wellness.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ageOn } from '../users/age.js';
import { parseAnswer } from './ai-output.js';
import { buildMessages } from './ai-prompt.js';
import { addDays, buildSummary, type MetricRow } from './ai-summary.js';
import { AI_CONSENT_VERSION, MONTHLY_REPORTS, REPORT_DAYS, type AiLanguage } from './ai.constants.js';
import { costUsd, DeepSeekClient } from './deepseek.client.js';

export const AI_MIN_AGE = 18;

function toReport(report: AiReport) {
  return {
    id: report.id,
    createdAt: report.createdAt,
    periodStart: report.periodStart.toISOString().slice(0, 10),
    periodEnd: report.periodEnd.toISOString().slice(0, 10),
    daysRecorded: report.daysRecorded,
    language: report.language,
    summary: report.summary,
    insights: report.insights as string[],
    actions: report.actions as string[],
    sample: report.sample,
  };
}

/**
 * AI health reports (DV-34..40). Every report checks, in this order: age 18+, current consent,
 * monthly quota, service available, enough data. Only a minimised summary is sent (SEC-02).
 */
@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  /** Users with a report in progress: one at a time each, so the quota cannot be raced. */
  private readonly running = new Set<string>();

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WellnessService) private readonly wellness: WellnessService,
    @Inject(DeepSeekClient) private readonly client: DeepSeekClient,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  private async context(userId: string) {
    const [user, preferences] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        include: { profile: true, aiConsent: true },
      }),
      this.wellness.preferences(userId),
    ]);
    const birthDate = user.profile?.birthDate?.toISOString().slice(0, 10);
    const age = birthDate ? ageOn(birthDate) : undefined;
    const eligibility: 'adult' | 'under18' | 'unknown' =
      age === undefined ? 'unknown' : age < AI_MIN_AGE ? 'under18' : 'adult';
    const consent = user.aiConsent;
    return {
      user,
      age,
      eligibility,
      consented:
        !!consent && !consent.withdrawnAt && consent.version === AI_CONSENT_VERSION,
      // Demo account: no monthly limit. Only possible with DEMO_MODE=true, which production refuses.
      unlimited: isDemoEmail(user.email),
      timeZone: preferences.timeZone,
      today: todayIn(preferences.timeZone),
    };
  }

  private async usedThisMonth(userId: string, timeZone: string, today: string) {
    const rows = await this.prisma.aiReport.findMany({
      where: { userId, sample: false, createdAt: { gte: new Date(Date.now() - 32 * 86400_000) } },
      select: { createdAt: true },
    });
    const month = today.slice(0, 7);
    return rows.filter((row) => todayIn(timeZone, row.createdAt).slice(0, 7) === month).length;
  }

  /** Monthly spending switch for the whole app (DV-39). */
  private async overBudget() {
    const budget = Number(this.config.get<string>('AI_MONTHLY_BUDGET_USD') ?? 5);
    const now = new Date();
    const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const spent = await this.prisma.aiUsage.aggregate({
      where: { createdAt: { gte: since } },
      _sum: { costUsd: true },
    });
    return (spent._sum.costUsd ?? 0) >= budget;
  }

  private async rows(userId: string, today: string): Promise<MetricRow[]> {
    const where = {
      userId,
      date: {
        gte: new Date(`${addDays(today, -2 * REPORT_DAYS)}T00:00:00Z`),
        lte: new Date(`${addDays(today, -1)}T00:00:00Z`),
      },
    };
    const [metrics, legacy] = await Promise.all([
      this.prisma.dailyMetric.findMany({ where, select: { date: true, type: true, value: true } }),
      this.prisma.dailyActivity.findMany({ where, select: { date: true, steps: true } }),
    ]);
    const rows = metrics.map((m) => ({ date: m.date.toISOString().slice(0, 10), type: m.type, value: m.value }));
    const withSteps = new Set(rows.filter((r) => r.type === 'steps').map((r) => r.date));
    for (const day of legacy) {
      const date = day.date.toISOString().slice(0, 10);
      if (!withSteps.has(date)) rows.push({ date, type: 'steps', value: day.steps });
    }
    return rows;
  }

  async status(userId: string) {
    const ctx = await this.context(userId);
    const [used, rows, overBudget] = await Promise.all([
      this.usedThisMonth(userId, ctx.timeZone, ctx.today),
      this.rows(userId, ctx.today),
      this.overBudget(),
    ]);
    const { daysRecorded } = buildSummary(rows, ctx.today, { age: ctx.age ?? AI_MIN_AGE, stepGoal: 8000 });
    return {
      eligibility: ctx.eligibility,
      consent: ctx.consented,
      consentVersion: AI_CONSENT_VERSION,
      quota: ctx.unlimited
        ? null
        : { limit: MONTHLY_REPORTS, used, left: Math.max(0, MONTHLY_REPORTS - used) },
      daysRecorded,
      reportDays: REPORT_DAYS,
      available: this.client.configured && !overBudget,
    };
  }

  async giveConsent(userId: string, version: string) {
    const ctx = await this.context(userId);
    if (ctx.eligibility !== 'adult') throw new ForbiddenException({ code: 'age' });
    if (version !== AI_CONSENT_VERSION) throw new BadRequestException({ code: 'version' });
    const data = { version, givenAt: new Date(), withdrawnAt: null };
    await this.prisma.aiConsent.upsert({ where: { userId }, update: data, create: { userId, ...data } });
    return this.status(userId);
  }

  async withdrawConsent(userId: string) {
    await this.prisma.aiConsent.updateMany({
      where: { userId, withdrawnAt: null },
      data: { withdrawnAt: new Date() },
    });
  }

  async createReport(userId: string, language: AiLanguage, confirmFewDays = false) {
    if (this.running.has(userId)) throw new ConflictException({ code: 'busy' });
    this.running.add(userId);
    try {
      const ctx = await this.context(userId);
      if (ctx.eligibility !== 'adult' || ctx.age === undefined)
        throw new ForbiddenException({ code: 'age' });
      if (!ctx.consented) throw new ForbiddenException({ code: 'consent' });
      if (!ctx.unlimited && (await this.usedThisMonth(userId, ctx.timeZone, ctx.today)) >= MONTHLY_REPORTS)
        throw new HttpException({ code: 'quota' }, 429);
      if (!this.client.configured || (await this.overBudget()))
        throw new ServiceUnavailableException({ code: 'unavailable' });

      const built = buildSummary(await this.rows(userId, ctx.today), ctx.today, {
        age: ctx.age,
        stepGoal: ctx.user.profile?.stepGoal ?? 8000,
        mainGoal: ctx.user.profile?.mainGoal,
      });
      if (built.daysRecorded === 0) throw new UnprocessableEntityException({ code: 'noData' });
      if (built.daysRecorded < REPORT_DAYS && !confirmFewDays)
        throw new ConflictException({ code: 'fewDays', daysRecorded: built.daysRecorded });

      const started = Date.now();
      const log = (status: string, inputTokens = 0, outputTokens = 0) => ({
        userId,
        status,
        inputTokens,
        outputTokens,
        costUsd: costUsd(inputTokens, outputTokens),
        ms: Date.now() - started,
      });
      let result;
      try {
        result = await this.client.chat(buildMessages(built.summary, language, built.daysRecorded));
      } catch (reason) {
        this.logger.warn(`AI report failed: ${reason instanceof Error ? reason.message : 'unknown'}`);
        await this.prisma.aiUsage.create({ data: log('error') });
        throw new ServiceUnavailableException({ code: 'unavailable' });
      }
      const answer = parseAnswer(result.content);
      if (!answer) {
        await this.prisma.aiUsage.create({ data: log('invalid', result.inputTokens, result.outputTokens) });
        throw new ServiceUnavailableException({ code: 'unavailable' });
      }
      const [report] = await this.prisma.$transaction([
        this.prisma.aiReport.create({
          data: {
            userId,
            periodStart: new Date(`${built.periodStart}T00:00:00Z`),
            periodEnd: new Date(`${built.periodEnd}T00:00:00Z`),
            daysRecorded: built.daysRecorded,
            language,
            ...answer,
          },
        }),
        this.prisma.aiUsage.create({ data: log('ok', result.inputTokens, result.outputTokens) }),
      ]);
      return toReport(report);
    } finally {
      this.running.delete(userId);
    }
  }

  async list(userId: string) {
    const reports = await this.prisma.aiReport.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return reports.map(toReport);
  }

  async get(userId: string, id: string) {
    const report = await this.prisma.aiReport.findFirst({ where: { id, userId } });
    if (!report) throw new NotFoundException();
    return toReport(report);
  }
}
