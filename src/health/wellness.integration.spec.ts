import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { HealthController } from './health.controller.js';
import { WellnessController } from './wellness.controller.js';
import { WellnessService } from './wellness.service.js';
import { UsersController } from '../users/users.controller.js';
import { GroupsService } from '../groups/groups.service.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { todayIn } from './streak.js';

describe.skipIf(process.env.RUN_WELLNESS_DB_TESTS !== '1')(
  'wellness HTTP and local PostgreSQL',
  () => {
    let app: INestApplication;
    let prisma: PrismaService;
    let jwt: JwtService;
    let base: string;
    const users: string[] = [];
    beforeAll(async () => {
      process.loadEnvFile('.env');
      prisma = new PrismaService();
      jwt = new JwtService({ secret: 'wellness-tests-only' });
      const module = await Test.createTestingModule({
        controllers: [HealthController, WellnessController, UsersController],
        providers: [
          WellnessService,
          GroupsService,
          {
            provide: FirebaseService,
            useValue: { deleteUser: async () => undefined },
          },
          JwtAuthGuard,
          { provide: PrismaService, useValue: prisma },
          { provide: JwtService, useValue: jwt },
        ],
      }).compile();
      app = module.createNestApplication();
      app.useGlobalPipes(
        new ValidationPipe({
          whitelist: true,
          forbidNonWhitelisted: true,
          transform: true,
        }),
      );
      await app.listen(0, '127.0.0.1');
      base = await app.getUrl();
    });
    afterAll(async () => {
      if (prisma)
        await prisma.user.deleteMany({ where: { id: { in: users } } });
      if (app) await app.close();
      if (prisma) await prisma.$disconnect();
    });
    async function fixture() {
      const uid = 'wellness-test-' + randomUUID();
      const user = await prisma.user.create({
        data: {
          firebaseUid: uid,
          email: uid + '@example.invalid',
          profile: { create: { stepGoal: 8000 } },
        },
      });
      users.push(user.id);
      const session = await prisma.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: randomUUID(),
          deviceIdHash: randomUUID(),
          platform: 'web',
          expiresAt: new Date(Date.now() + 86400000),
        },
      });
      return {
        userId: user.id,
        token: await jwt.signAsync({ sub: user.id, sid: session.id }),
      };
    }
    const request = (token: string, path: string, body?: unknown) =>
      fetch(base + path, {
        method: body === undefined ? 'GET' : 'PUT',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    it('clears only the selected manual weight and keeps the profile and other dates intact', async () => {
      const a = await fixture(),
        b = await fixture();
      const date = '2026-10-16';
      for (const [token, when] of [
        [a.token, date],
        [a.token, '2026-10-15'],
        [b.token, date],
      ]) {
        expect(
          (
            await request(token, '/health/metrics', {
              date: when,
              source: 'manual',
              metrics: [{ type: 'weightKg', value: 55 }],
            })
          ).status,
        ).toBe(200);
      }
      const removal = {
        date,
        source: 'manual',
        metrics: [],
        clearWeight: true,
      };
      for (let repeat = 0; repeat < 2; repeat++) {
        const response = await request(a.token, '/health/metrics', removal);
        expect(response.status).toBe(200);
        expect(
          (await response.json()).metrics.some(
            (metric: { type: string }) => metric.type === 'weightKg',
          ),
        ).toBe(false);
      }
      const reload = await request(a.token, '/health/day?date=' + date);
      expect(
        (await reload.json()).metrics.some(
          (metric: { type: string }) => metric.type === 'weightKg',
        ),
      ).toBe(false);
      for (const [token, when] of [
        [a.token, '2026-10-15'],
        [b.token, date],
      ]) {
        const response = await request(token, '/health/day?date=' + when);
        expect(
          (await response.json()).metrics.find(
            (metric: { type: string }) => metric.type === 'weightKg',
          ).value,
        ).toBe(55);
      }
      expect(
        (
          await request(a.token, '/health/metrics', {
            ...removal,
            metrics: [{ type: 'weightKg', value: 60 }],
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await request(a.token, '/health/metrics', {
            ...removal,
            clearWeight: false,
          })
        ).status,
      ).toBe(400);
    });
    it('exports canonical health data and units only for the authenticated account', async () => {
      const a = await fixture(),
        b = await fixture();
      for (const [token, value] of [
        [a.token, 750],
        [b.token, 1250],
      ] as const) {
        await request(token, '/health/metrics', {
          date: '2026-10-16',
          source: 'manual',
          metrics: [
            { type: 'waterMl', value },
            { type: 'weightKg', value: 55 },
          ],
        });
      }
      await request(a.token, '/me/preferences', {
        weightUnit: 'lb',
        heightUnit: 'cm',
        distanceUnit: 'km',
        timeFormat: '24',
        timeZone: 'Asia/Hong_Kong',
      });
      const response = await request(a.token, '/me/export');
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(
        body.dailyMetrics.find(
          (metric: { type: string }) => metric.type === 'waterMl',
        ).value,
      ).toBe(750);
      expect(body.dailyMetrics).toHaveLength(2);
      expect(body.preferences.weightUnit).toBe('lb');
      expect(body.refreshTokens).toBeUndefined();
      // Devices are exported for the user to see (DV-73), but never their hashes.
      expect(JSON.stringify(body.trustedDevices ?? [])).not.toMatch(/Hash/);
    });
    it('saves canonical daily values, is idempotent, and isolates accounts', async () => {
      const a = await fixture(),
        b = await fixture();
      const payload = {
        date: '2026-10-16',
        source: 'manual',
        metrics: [
          { type: 'steps', value: 4000 },
          { type: 'waterMl', value: 1000 },
        ],
      };
      expect((await request(a.token, '/health/metrics', payload)).status).toBe(
        200,
      );
      const repeat = await request(a.token, '/health/metrics', payload);
      const body = await repeat.json();
      expect(body.metrics).toHaveLength(2);
      expect(body.score.value).toBe(50);
      expect(
        body.metrics.find((m: { type: string }) => m.type === 'waterMl').unit,
      ).toBe('ml');
      const other = await (
        await request(b.token, '/health/day?date=2026-10-16')
      ).json();
      expect(other.metrics).toHaveLength(0);
      expect(other.score.value).toBeNull();
      const daily = await (
        await request(a.token, '/health/daily?from=2026-10-16&to=2026-10-16')
      ).json();
      expect(daily[0].source).toBe('manual');
      expect(daily[0].steps).toBe(4000);
    });
    it('protects device values and retains an explicit manual override on later uploads', async () => {
      const a = await fixture();
      const payload = {
        date: '2026-10-16',
        source: 'device',
        metrics: [{ type: 'steps', value: 6000 }],
      };
      await request(a.token, '/health/metrics', payload);
      expect(
        (
          await request(a.token, '/health/metrics', {
            ...payload,
            source: 'manual',
          })
        ).status,
      ).toBe(409);
      expect(
        (
          await request(a.token, '/health/metrics', {
            ...payload,
            source: 'manual',
            overrideDevice: true,
            metrics: [{ type: 'steps', value: 9000 }],
          })
        ).status,
      ).toBe(200);
      const response = await request(a.token, '/health/metrics', payload);
      expect((await response.json()).metrics[0].value).toBe(9000);
    });
    it('rejects invalid dates, values, duplicates and unknown fields', async () => {
      const a = await fixture();
      const base = {
        date: '2026-10-16',
        source: 'manual',
        metrics: [{ type: 'steps', value: 20 }],
      };
      for (const body of [
        { ...base, date: '2026-02-30' },
        { ...base, metrics: [{ type: 'waterMl', value: 10001 }] },
        { ...base, metrics: [{ type: 'mood', value: 0 }] },
        { ...base, metrics: [{ type: 'steps', value: 1.5 }] },
        { ...base, metrics: [...base.metrics, ...base.metrics] },
        { ...base, userId: 'somebody-else' },
      ])
        expect((await request(a.token, '/health/metrics', body)).status).toBe(
          400,
        );
    });
    it('stores selected units separately without converting canonical metrics', async () => {
      const a = await fixture();
      const prefs = {
        weightUnit: 'lb',
        heightUnit: 'ft',
        distanceUnit: 'mi',
        timeFormat: '12',
        timeZone: 'America/New_York',
      };
      expect((await request(a.token, '/me/preferences', prefs)).status).toBe(
        200,
      );
      expect(await (await request(a.token, '/me/preferences')).json()).toEqual(
        prefs,
      );
      expect(
        (
          await request(a.token, '/me/preferences', {
            ...prefs,
            timeZone: 'wrong/zone',
          })
        ).status,
      ).toBe(400);
      const day = await request(a.token, '/health/metrics', {
        date: '2026-10-16',
        source: 'manual',
        metrics: [{ type: 'weightKg', value: 70 }],
      });
      expect((await day.json()).metrics[0].value).toBe(70);
    });
    it('returns complete progress history with canonical overrides and account isolation', async () => {
      const a = await fixture();
      const b = await fixture();
      await prisma.dailyActivity.create({
        data: {
          userId: a.userId,
          date: new Date('2024-01-01'),
          steps: 100,
          source: 'device',
        },
      });
      await request(a.token, '/health/metrics', {
        date: '2024-01-01',
        source: 'manual',
        overrideDevice: true,
        metrics: [
          { type: 'steps', value: 0 },
          { type: 'activeMinutes', value: 30 },
        ],
      });
      const response = await request(a.token, '/health/progress?to=2026-10-16');
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual([
        { date: '2024-01-01', steps: 0, activeMinutes: 30 },
      ]);
      expect(await (await request(b.token, '/health/progress')).json()).toEqual(
        [],
      );
      expect(
        await (
          await request(a.token, '/health/progress?from=2026-01-01')
        ).json(),
      ).toEqual([]);
      expect(
        (await request(a.token, '/health/progress?from=2026-02-30')).status,
      ).toBe(400);
      expect((await fetch(base + '/health/progress')).status).toBe(401);
    });
    it('saves display names without changing other profile fields or another account', async () => {
      const a = await fixture(),
        b = await fixture();
      expect(
        (
          await request(a.token, '/me/profile', {
            displayName: '測試用戶',
            heightCm: 170,
          })
        ).status,
      ).toBe(200);
      const me = await (await request(a.token, '/me')).json();
      expect(me.profile.displayName).toBe('測試用戶');
      expect(me.profile.heightCm).toBe(170);
      expect(me.profile.stepGoal).toBe(8000);
      expect(
        (await (await request(b.token, '/me')).json()).profile.displayName,
      ).toBeNull();
      expect(
        (await request(a.token, '/me/profile', { displayName: 'x'.repeat(61) }))
          .status,
      ).toBe(400);
      expect(
        (await request(a.token, '/me/profile', { displayName: 123 })).status,
      ).toBe(400);
    });
    it('stores and removes only the current account avatar and rejects unsafe or oversized data', async () => {
      const a = await fixture(),
        b = await fixture();
      const avatarDataUrl = 'data:image/jpeg;base64,/9j/AA==';
      expect(
        (await request(a.token, '/me/profile', { avatarDataUrl })).status,
      ).toBe(200);
      expect(
        (await (await request(a.token, '/me')).json()).profile.avatarDataUrl,
      ).toBe(avatarDataUrl);
      expect(
        (await (await request(b.token, '/me')).json()).profile.avatarDataUrl,
      ).toBeNull();
      for (const value of [
        'https://example.invalid/photo.jpg',
        'data:image/svg+xml;base64,AAAA',
        'data:image/jpeg;base64,/9j/' + 'A'.repeat(90000),
      ])
        expect(
          (await request(a.token, '/me/profile', { avatarDataUrl: value }))
            .status,
        ).toBe(400);
      expect(
        (await request(a.token, '/me/profile', { avatarDataUrl: null })).status,
      ).toBe(200);
      const me = await (await request(a.token, '/me')).json();
      expect(me.profile.avatarDataUrl).toBeNull();
      expect(me.profile.stepGoal).toBe(8000);
    });
    it('marks all metric types and legacy days once, within range and per account', async () => {
      const a = await fixture(),
        b = await fixture();
      await request(a.token, '/health/metrics', {
        date: '2026-10-15',
        source: 'manual',
        metrics: [
          { type: 'waterMl', value: 0 },
          { type: 'mood', value: 3 },
        ],
      });
      await prisma.dailyActivity.create({
        data: {
          userId: a.userId,
          date: new Date('2026-10-16'),
          steps: 100,
          source: 'device',
        },
      });
      const path = '/health/calendar?from=2026-10-01&to=2026-10-31';
      expect(await (await request(a.token, path)).json()).toEqual({
        dates: ['2026-10-15', '2026-10-16'],
      });
      expect(await (await request(b.token, path)).json()).toEqual({
        dates: [],
      });
      for (const suffix of [
        '',
        '?from=2026-02-30&to=2026-03-01',
        '?from=2026-10-16&to=2026-10-01',
        '?from=2026-01-01&to=2026-12-31',
      ])
        expect(
          (await request(a.token, '/health/calendar' + suffix)).status,
        ).toBe(400);
      expect((await fetch(base + path)).status).toBe(401);
    });
    it('explains score changes against yesterday using the same engine', async () => {
      const a = await fixture();
      for (const [date, value] of [
        ['2026-10-15', 4000],
        ['2026-10-16', 8000],
      ] as const)
        await request(a.token, '/health/metrics', {
          date,
          source: 'manual',
          metrics: [{ type: 'steps', value }],
        });
      const day = await (
        await request(a.token, '/health/day?date=2026-10-16')
      ).json();
      expect(day.score.change).toBe(50);
      expect(
        day.score.changes.find((c: { id: string }) => c.id === 'activity')
          .difference,
      ).toBe(50);
    });
    it('summarises the week and the month from metrics and legacy rows', async () => {
      const a = await fixture();
      const b = await fixture();
      const today = todayIn('Asia/Hong_Kong');
      const daysAgo = (days: number) => {
        const date = new Date(`${today}T00:00:00.000Z`);
        date.setUTCDate(date.getUTCDate() - days);
        return date.toISOString().slice(0, 10);
      };
      for (const [date, value] of [
        [daysAgo(1), 6000],
        [daysAgo(3), 2000],
      ] as const)
        expect(
          (
            await request(a.token, '/health/metrics', {
              date,
              source: 'manual',
              metrics: [{ type: 'steps', value }],
            })
          ).status,
        ).toBe(200);
      await prisma.dailyActivity.create({
        data: {
          userId: a.userId,
          date: new Date(`${daysAgo(2)}T00:00:00.000Z`),
          steps: 1000,
          source: 'device',
        },
      });
      await request(b.token, '/health/metrics', {
        date: daysAgo(1),
        source: 'manual',
        metrics: [{ type: 'steps', value: 99999 }],
      });

      const week = await (
        await request(a.token, '/health/summary?range=week')
      ).json();
      expect(week).toMatchObject({
        range: 'week',
        to: today,
        days: 7,
        daysRecorded: 3,
        totalSteps: 9000,
        dailyAverage: Math.round(9000 / 7),
        bestDay: { date: daysAgo(1), steps: 6000 },
      });
      expect(week.series).toHaveLength(7);

      const month = await (
        await request(a.token, '/health/summary?range=month')
      ).json();
      expect(month.days).toBe(30);
      expect(month.totalSteps).toBe(9000);

      for (const suffix of ['', '?range=year', '?range=WEEK'])
        expect(
          (await request(a.token, '/health/summary' + suffix)).status,
        ).toBe(400);
      expect(
        (await fetch(base + '/health/summary?range=week')).status,
      ).toBe(401);
    });
  },
);
