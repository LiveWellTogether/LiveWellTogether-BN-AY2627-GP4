import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaService } from '../prisma/prisma.service.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { GroupsService } from '../groups/groups.service.js';
import { WellnessService } from '../health/wellness.service.js';
import { UsersController } from './users.controller.js';

/**
 * DV-73: every table that holds a user's data is exported by GET /me/export and removed by
 * DELETE /me. Tables only for security (hashed codes and tokens) are deleted but not exported.
 * Adding a model linked to User without listing it here makes the first test fail.
 */
const EXPORTED: Record<string, string> = {
  Profile: 'profile',
  DailyMetric: 'dailyMetrics',
  DailyActivity: 'dailyActivity',
  UserPreference: 'preferences',
  AiConsent: 'aiConsent',
  AiReport: 'aiReports',
  AiUsage: 'aiUsage',
  GroupMember: 'groups',
  TrustedDevice: 'trustedDevices',
  GroupCheer: 'cheers',
  CareInvite: 'careInvites',
  CareLink: 'careLinks',
  CareCheer: 'careCheers',
};
const DELETED_ONLY = ['EmailOtp', 'RefreshToken'];

describe('every model linked to a user is covered', () => {
  it('is either exported or listed as security-only', () => {
    const linked = Prisma.dmmf.datamodel.models
      .filter((model) => model.name !== 'User' && model.fields.some((f) => f.type === 'User'))
      .map((model) => model.name)
      .sort();
    expect(linked).toEqual([...Object.keys(EXPORTED), ...DELETED_ONLY].sort());
  });
  it('removes each of them with the user (cascade)', () => {
    for (const model of Prisma.dmmf.datamodel.models) {
      const toUser = model.fields.find((f) => f.type === 'User' && f.relationFromFields?.length);
      if (toUser) expect([model.name, toUser.relationOnDelete]).toEqual([model.name, 'Cascade']);
    }
  });
});

describe.skipIf(process.env.RUN_WELLNESS_DB_TESTS !== '1')('export and delete, local PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let base: string;
  const cleanup: string[] = [];

  beforeAll(async () => {
    process.loadEnvFile('.env');
    prisma = new PrismaService();
    jwt = new JwtService({ secret: 'privacy-tests-only' });
    const module = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }])],
      controllers: [UsersController],
      providers: [
        GroupsService,
        WellnessService,
        JwtAuthGuard,
        { provide: FirebaseService, useValue: { deleteUser: async () => undefined } },
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: jwt },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });
  afterAll(async () => {
    if (prisma) {
      await prisma.group.deleteMany({ where: { code: { startsWith: 'PRV' } } });
      await prisma.user.deleteMany({ where: { id: { in: cleanup } } });
    }
    if (app) await app.close();
    if (prisma) await prisma.$disconnect();
  });

  async function fullUser() {
    const uid = 'privacy-test-' + randomUUID();
    const day = new Date('2026-10-01T00:00:00Z');
    const user = await prisma.user.create({
      data: {
        firebaseUid: uid,
        email: uid + '@example.invalid',
        profile: { create: { displayName: 'Privacy Test' } },
        preferences: { create: {} },
        dailyMetrics: { create: { date: day, type: 'steps', value: 5000, unit: 'count', source: 'manual' } },
        dailyActivity: { create: { date: day, steps: 5000, source: 'manual' } },
        aiConsent: { create: { version: 'test' } },
        aiReports: {
          create: { periodStart: day, periodEnd: day, daysRecorded: 1, language: 'en', summary: 's', insights: [], actions: [] },
        },
        aiUsage: { create: { status: 'ok' } },
        trustedDevices: { create: { deviceIdHash: randomUUID(), platform: 'web', browser: 'Chrome' } },
        emailOtps: { create: { codeHash: 'x', deviceIdHash: 'x', platform: 'web', expiresAt: new Date() } },
      },
    });
    cleanup.push(user.id);
    const session = await prisma.refreshToken.create({
      data: { userId: user.id, tokenHash: randomUUID(), deviceIdHash: randomUUID(), platform: 'web', expiresAt: new Date(Date.now() + 86400000) },
    });
    return { id: user.id, token: await jwt.signAsync({ sub: user.id, sid: session.id }) };
  }
  async function plainUser() {
    const uid = 'privacy-test-' + randomUUID();
    const user = await prisma.user.create({ data: { firebaseUid: uid, email: uid + '@example.invalid' } });
    cleanup.push(user.id);
    return user.id;
  }
  const call = (token: string, method: string, path: string) =>
    fetch(base + path, { method, headers: { Authorization: 'Bearer ' + token } });

  it('exports every table and deletes everything, handing over or removing groups', async () => {
    const me = await fullUser();
    const friend = await plainUser();
    const shared = await prisma.group.create({
      data: { name: 'Shared', code: 'PRV' + randomUUID().slice(0, 5), ownerId: me.id, members: { create: [{ userId: me.id }, { userId: friend }] } },
    });
    const alone = await prisma.group.create({
      data: { name: 'Alone', code: 'PRV' + randomUUID().slice(0, 5), ownerId: me.id, members: { create: [{ userId: me.id }] } },
    });

    await prisma.groupCheer.create({ data: { groupId: shared.id, fromUserId: me.id, message: 'keep_going' } });
    await prisma.careInvite.create({
      data: { code: 'PRV' + randomUUID().slice(0, 5), fromUserId: me.id, share: true, expiresAt: new Date(Date.now() + 3600_000) },
    });
    const care = await prisma.careLink.create({ data: { userAId: friend, userBId: me.id, aShares: true, bShares: false } });
    await prisma.careCheer.create({ data: { linkId: care.id, fromUserId: me.id, message: 'proud' } });
    const exported = await (await call(me.token, 'GET', '/me/export')).json();
    for (const key of Object.values(EXPORTED)) {
      const value = exported[key];
      expect([key, Array.isArray(value) ? value.length > 0 : !!value]).toEqual([key, true]);
    }
    expect(exported.groups).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Shared', owner: true })]));
    expect(JSON.stringify(exported.trustedDevices)).not.toContain('Hash');

    expect((await call(me.token, 'DELETE', '/me')).status).toBe(204);
    const where = { where: { userId: me.id } };
    const left = await Promise.all([
      prisma.profile.count(where),
      prisma.dailyMetric.count(where),
      prisma.dailyActivity.count(where),
      prisma.userPreference.count(where),
      prisma.aiConsent.count(where),
      prisma.aiReport.count(where),
      prisma.aiUsage.count(where),
      prisma.groupMember.count(where),
      prisma.groupCheer.count({ where: { fromUserId: me.id } }),
      prisma.trustedDevice.count(where),
      prisma.emailOtp.count(where),
      prisma.refreshToken.count(where),
      prisma.user.count({ where: { id: me.id } }),
    ]);
    expect(left).toEqual(left.map(() => 0));
    expect(await prisma.group.findUnique({ where: { id: alone.id } })).toBeNull();
    expect(await prisma.group.findUnique({ where: { id: shared.id } })).toMatchObject({ ownerId: friend });
  });
});
