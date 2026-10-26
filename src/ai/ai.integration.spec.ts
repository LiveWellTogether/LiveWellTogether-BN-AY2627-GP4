import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaService } from '../prisma/prisma.service.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { WellnessService } from '../health/wellness.service.js';
import { GroupsService } from '../groups/groups.service.js';
import { todayIn } from '../health/streak.js';
import { UsersController } from '../users/users.controller.js';
import { MailService } from '../mail/mail.service.js';
import { addDays } from './ai-summary.js';
import { AI_CONSENT_VERSION, MONTHLY_REPORTS } from './ai.constants.js';
import { AiController } from './ai.controller.js';
import { AiService } from './ai.service.js';
import { DeepSeekClient } from './deepseek.client.js';

// DeepSeek is never called in tests: this fake answers instead.
const ANSWER = JSON.stringify({
  summary: 'A steady week.',
  insights: ['Good steps.', 'Short sleep on Friday.', 'Water was low.'],
  actions: ['Walk after lunch.', 'Go to bed earlier on Friday.', 'Carry a bottle.'],
});
const mail = { sendAiBudgetAlert: vi.fn(async () => undefined) };
const fake = {
  configured: true,
  chat: vi.fn(async () => ({ content: ANSWER, inputTokens: 1500, outputTokens: 400 })),
};

describe.skipIf(process.env.RUN_WELLNESS_DB_TESTS !== '1')('AI reports HTTP and local PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let base: string;
  const users: string[] = [];
  const today = todayIn('Asia/Hong_Kong');

  beforeAll(async () => {
    process.loadEnvFile('.env');
    prisma = new PrismaService();
    jwt = new JwtService({ secret: 'ai-tests-only' });
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ ignoreEnvFile: true }),
        ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }]),
      ],
      controllers: [AiController, UsersController],
      providers: [
        AiService,
        WellnessService,
        GroupsService,
        JwtAuthGuard,
        { provide: DeepSeekClient, useValue: fake },
        { provide: FirebaseService, useValue: {} },
        { provide: MailService, useValue: mail },
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: jwt },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });
  beforeEach(() => {
    fake.chat.mockClear();
    delete process.env.DEMO_MODE;
  });
  afterAll(async () => {
    if (prisma) await prisma.user.deleteMany({ where: { id: { in: users } } });
    if (app) await app.close();
    if (prisma) await prisma.$disconnect();
  });

  async function fixture(birthDate: string | null, recordedDays: number) {
    const uid = 'ai-test-' + randomUUID();
    const user = await prisma.user.create({
      data: {
        firebaseUid: uid,
        email: uid + '@example.invalid',
        profile: { create: { displayName: 'Private Name', birthDate: birthDate ? new Date(birthDate) : null } },
      },
    });
    users.push(user.id);
    for (let i = 1; i <= recordedDays; i++)
      await prisma.dailyMetric.create({
        data: { userId: user.id, date: new Date(`${addDays(today, -i)}T00:00:00Z`), type: 'steps', value: 7000 + i, unit: 'count', source: 'manual' },
      });
    const session = await prisma.refreshToken.create({
      data: { userId: user.id, tokenHash: randomUUID(), deviceIdHash: randomUUID(), platform: 'web', expiresAt: new Date(Date.now() + 86400000) },
    });
    return { userId: user.id, email: user.email, token: await jwt.signAsync({ sub: user.id, sid: session.id }) };
  }
  const call = (token: string, method: string, path: string, body?: unknown) =>
    fetch(base + path, {
      method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const consent = (token: string) => call(token, 'POST', '/ai/consent', { version: AI_CONSENT_VERSION });
  const report = (token: string, confirmFewDays?: boolean, key?: string, language = 'en') =>
    fetch(base + '/ai/reports', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: JSON.stringify({ language, confirmFewDays }),
    });
  /** Change yesterday's step count, so the next press sees different data (DV-42). */
  const changeSteps = (userId: string, value: number) =>
    prisma.dailyMetric.updateMany({
      where: { userId, type: 'steps', date: new Date(`${addDays(today, -1)}T00:00:00Z`) },
      data: { value },
    });
  const quota = async (token: string) =>
    (await (await call(token, 'GET', '/ai/status')).json()).quota as { used: number; left: number };

  it('blocks under-18s and users without a date of birth, even with a direct API call', async () => {
    const young = await fixture(`${Number(today.slice(0, 4)) - 16}-01-01`, 7);
    expect(await (await call(young.token, 'GET', '/ai/status')).json()).toMatchObject({ eligibility: 'under18', consent: false });
    expect((await consent(young.token)).status).toBe(403);
    expect((await report(young.token)).status).toBe(403);
    const unknown = await fixture(null, 7);
    expect((await report(unknown.token)).status).toBe(403);
    expect(fake.chat).not.toHaveBeenCalled();
  });

  it('needs consent to the current text version, and withdrawing stops reports', async () => {
    const adult = await fixture('1990-05-01', 7);
    expect(await (await report(adult.token)).json()).toMatchObject({ code: 'consent' });
    expect((await call(adult.token, 'POST', '/ai/consent', { version: 'old' })).status).toBe(400);
    const status = await (await consent(adult.token)).json();
    expect(status).toMatchObject({ eligibility: 'adult', consent: true, quota: { limit: MONTHLY_REPORTS, left: MONTHLY_REPORTS }, daysRecorded: 7 });
    expect((await call(adult.token, 'DELETE', '/ai/consent')).status).toBe(204);
    expect((await report(adult.token)).status).toBe(403);
  });

  it('asks before a report from fewer than 7 days, and refuses with no data', async () => {
    const empty = await fixture('1990-05-01', 0);
    await consent(empty.token);
    expect(await (await report(empty.token, true)).json()).toMatchObject({ code: 'noData' });

    const few = await fixture('1990-05-01', 3);
    await consent(few.token);
    const asked = await report(few.token);
    expect(asked.status).toBe(409);
    expect(await asked.json()).toMatchObject({ code: 'fewDays', daysRecorded: 3 });
    expect(fake.chat).not.toHaveBeenCalled();

    const done = await report(few.token, true);
    expect(done.status).toBe(201);
    expect(await done.json()).toMatchObject({ daysRecorded: 3, summary: 'A steady week.' });
    expect(await (await call(few.token, 'GET', '/ai/status')).json()).toMatchObject({ quota: { used: 1, left: MONTHLY_REPORTS - 1 } });
  });

  it('sends only minimised data, saves the report and logs the cost', async () => {
    const adult = await fixture('1990-05-01', 7);
    await consent(adult.token);
    const created = await (await report(adult.token)).json();
    const sent = JSON.stringify(fake.chat.mock.calls[0]);
    expect(sent).not.toContain('Private Name');
    expect(sent).not.toContain(adult.email);
    expect(sent).not.toContain(adult.userId);
    expect(sent).not.toContain('1990');

    expect(await (await call(adult.token, 'GET', `/ai/reports/${created.id}`)).json()).toMatchObject({ id: created.id, actions: expect.any(Array) });
    expect(await (await call(adult.token, 'GET', '/ai/reports')).json()).toHaveLength(1);
    const usage = await prisma.aiUsage.findMany({ where: { userId: adult.userId } });
    expect(usage).toMatchObject([{ status: 'ok', inputTokens: 1500, outputTokens: 400 }]);

    const other = await fixture('1990-05-01', 7);
    expect((await call(other.token, 'GET', `/ai/reports/${created.id}`)).status).toBe(404);
  });

  it('allows 5 new analyses a month; the demo account has no limit only in demo mode', async () => {
    const adult = await fixture('1990-05-01', 7);
    await consent(adult.token);
    // Every press needs new data, otherwise DV-42 would show the earlier report and spend nothing.
    for (let i = 0; i < MONTHLY_REPORTS; i++) {
      await changeSteps(adult.userId, 7001 + i);
      expect((await report(adult.token)).status).toBe(201);
    }
    expect(await quota(adult.token)).toMatchObject({ used: MONTHLY_REPORTS, left: 0 });
    await changeSteps(adult.userId, 9000);
    const blocked = await report(adult.token);
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toMatchObject({ code: 'quota' });

    process.env.DEMO_MODE = 'true';
    process.env.DEMO_EMAIL = adult.email;
    try {
      expect(await (await call(adult.token, 'GET', '/ai/status')).json()).toMatchObject({ quota: null });
      await changeSteps(adult.userId, 9100);
      expect((await report(adult.token)).status).toBe(201);
    } finally {
      delete process.env.DEMO_MODE;
      delete process.env.DEMO_EMAIL;
    }
    await changeSteps(adult.userId, 9200);
    expect((await report(adult.token)).status).toBe(429);
  });

  it('does not use the quota when the AI answer is bad', async () => {
    const adult = await fixture('1990-05-01', 7);
    await consent(adult.token);
    fake.chat.mockResolvedValueOnce({ content: '{"summary":"only this"}', inputTokens: 10, outputTokens: 5 });
    expect((await report(adult.token)).status).toBe(503);
    expect(await (await call(adult.token, 'GET', '/ai/status')).json()).toMatchObject({ quota: { used: 0 } });
    expect(await prisma.aiUsage.findMany({ where: { userId: adult.userId } })).toMatchObject([{ status: 'invalid' }]);
  });

  it('withdraws AI consent when the date of birth changes to under 18, and exports AI data', async () => {
    const adult = await fixture('1990-05-01', 7);
    await consent(adult.token);
    const birthDate = `${Number(today.slice(0, 4)) - 15}-01-01`;
    expect((await call(adult.token, 'PUT', '/me/profile', { birthDate })).status).toBe(200);
    expect(await (await call(adult.token, 'GET', '/ai/status')).json()).toMatchObject({ eligibility: 'under18', consent: false });
    const exported = await (await call(adult.token, 'GET', '/me/export')).json();
    expect(exported.aiConsent).toMatchObject({ version: AI_CONSENT_VERSION, withdrawnAt: expect.any(String) });
    expect(exported).toHaveProperty('aiReports');
  });

  it('returns the same report for a repeated Idempotency-Key, using the quota once', async () => {
    const adult = await fixture('1990-05-01', 7);
    await consent(adult.token);
    const key = 'press-' + randomUUID();
    const first = await (await report(adult.token, false, key)).json();
    const again = await report(adult.token, false, key);
    expect(again.status).toBe(201);
    expect((await again.json()).id).toBe(first.id);
    expect(fake.chat).toHaveBeenCalledTimes(1);
    expect(await (await call(adult.token, 'GET', '/ai/status')).json()).toMatchObject({ quota: { used: 1 } });
    expect((await report(adult.token, false, 'bad key!')).status).toBe(400);
  });

  it('stops calling DeepSeek for a while after 3 failures in a row', async () => {
    const adult = await fixture('1990-05-01', 7);
    await consent(adult.token);
    const breaker = app.get(AiService).breaker;
    fake.chat.mockRejectedValue(new Error('down'));
    try {
      for (let i = 0; i < 3; i++) {
        await changeSteps(adult.userId, 7100 + i); // new data each time, so DV-42 cannot reuse a report
        expect((await report(adult.token)).status).toBe(503);
      }
      const blocked = await report(adult.token);
      expect(await blocked.json()).toMatchObject({ code: 'unavailable', reason: 'down' });
      expect(fake.chat).toHaveBeenCalledTimes(3);
      expect(await (await call(adult.token, 'GET', '/ai/status')).json()).toMatchObject({ available: false, unavailableReason: 'down', quota: { used: 0 } });
    } finally {
      fake.chat.mockReset();
      fake.chat.mockImplementation(async () => ({ content: ANSWER, inputTokens: 1500, outputTokens: 400 }));
      breaker.success();
    }
  });

  it('sends one budget alert, and stops reports when the budget is used up', async () => {
    const adult = await fixture('1990-05-01', 7);
    await consent(adult.token);
    const spent = await prisma.aiUsage.aggregate({ where: { createdAt: { gte: new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)) } }, _sum: { costUsd: true } });
    const before = spent._sum.costUsd ?? 0;
    process.env.AI_ALERT_EMAIL = 'team@example.invalid';
    // Budget just above what is spent: the next report passes 80%, the one after hits 100%.
    process.env.AI_MONTHLY_BUDGET_USD = String(before + 0.0015);
    try {
      expect((await report(adult.token)).status).toBe(201);
      const alerts = await prisma.aiUsage.count({ where: { status: 'alert', createdAt: { gte: new Date(Date.now() - 60_000) } } });
      const earlier = await prisma.aiUsage.count({ where: { status: 'alert' } });
      expect(alerts + earlier).toBeGreaterThan(0);
      await changeSteps(adult.userId, 8100);
      expect((await report(adult.token)).status).toBe(201);
      await changeSteps(adult.userId, 8200);
      const stopped = await report(adult.token);
      expect(await stopped.json()).toMatchObject({ code: 'unavailable', reason: 'budget' });
    } finally {
      delete process.env.AI_MONTHLY_BUDGET_USD;
      delete process.env.AI_ALERT_EMAIL;
    }
  });

  it('shows the saved report and spends one credit when the data has not changed', async () => {
    const adult = await fixture('1990-05-01', 7);
    await consent(adult.token);
    const first = await (await report(adult.token)).json();
    expect(first.reused).toBe(false);

    const again = await report(adult.token);
    expect(again.status).toBe(201);
    expect(await again.json()).toMatchObject({
      id: first.id,
      createdAt: first.createdAt,
      summary: first.summary,
      reused: true,
    });

    expect(fake.chat).toHaveBeenCalledTimes(1);
    expect(await quota(adult.token)).toMatchObject({ used: 1, left: MONTHLY_REPORTS - 1 });
    expect(await (await call(adult.token, 'GET', '/ai/reports')).json()).toHaveLength(1);
    expect(await prisma.aiUsage.count({ where: { userId: adult.userId, status: 'ok' } })).toBe(1);
  });

  it('spends a new credit when the data changes, and none when only the language changes', async () => {
    const adult = await fixture('1990-05-01', 7);
    await consent(adult.token);
    const english = await (await report(adult.token)).json();

    // Same numbers in another language: the report we already have, still written in English, and
    // the response says which language that is so the app can label it.
    const chinese = await report(adult.token, false, undefined, 'zh-Hant');
    expect(chinese.status).toBe(201);
    expect(await chinese.json()).toMatchObject({ id: english.id, language: 'en', reused: true });
    expect(fake.chat).toHaveBeenCalledTimes(1);
    expect(await quota(adult.token)).toMatchObject({ used: 1 });

    await changeSteps(adult.userId, 7500);
    const changed = await (await report(adult.token)).json();
    expect(changed.id).not.toBe(english.id);
    expect(changed.reused).toBe(false);
    expect(fake.chat).toHaveBeenCalledTimes(2);

    // Back to the earlier data: the report from then is still the right answer.
    await changeSteps(adult.userId, 7001);
    const back = await (await report(adult.token)).json();
    expect(back).toMatchObject({ id: english.id, reused: true });
    expect(fake.chat).toHaveBeenCalledTimes(2);
    expect(await quota(adult.token)).toMatchObject({ used: 2 });
  });

  it('shows the saved report even when this month has no credits left', async () => {
    const adult = await fixture('1990-05-01', 7);
    await consent(adult.token);
    let last;
    for (let i = 0; i < MONTHLY_REPORTS; i++) {
      await changeSteps(adult.userId, 6001 + i);
      last = await (await report(adult.token)).json();
    }
    expect(await quota(adult.token)).toMatchObject({ used: MONTHLY_REPORTS, left: 0 });
    const reused = await report(adult.token);
    expect(reused.status).toBe(201);
    expect(await reused.json()).toMatchObject({ id: last.id, reused: true });
    expect(fake.chat).toHaveBeenCalledTimes(MONTHLY_REPORTS);
  });
});
