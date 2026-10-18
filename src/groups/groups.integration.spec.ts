import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaService } from '../prisma/prisma.service.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { WellnessService } from '../health/wellness.service.js';
import { GroupsController } from './groups.controller.js';
import { GroupsService, MAX_GROUPS_PER_USER, newCode, normaliseCode } from './groups.service.js';

describe('group codes', () => {
  it('are 6 characters without look-alike letters', () => {
    for (let i = 0; i < 200; i++) expect(newCode()).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
  });
  it('accept lower case, spaces and dashes', () => {
    expect(normaliseCode(' abc-12 3 ')).toBe('ABC123');
  });
});

describe.skipIf(process.env.RUN_WELLNESS_DB_TESTS !== '1')('groups HTTP and local PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let base: string;
  const users: string[] = [];
  beforeAll(async () => {
    process.loadEnvFile('.env');
    prisma = new PrismaService();
    jwt = new JwtService({ secret: 'groups-tests-only' });
    const module = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }])],
      controllers: [GroupsController],
      providers: [
        GroupsService,
        WellnessService,
        JwtAuthGuard,
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: jwt },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });
  afterAll(async () => {
    if (prisma) {
      await prisma.group.deleteMany({ where: { ownerId: { in: users } } });
      await prisma.user.deleteMany({ where: { id: { in: users } } });
    }
    if (app) await app.close();
    if (prisma) await prisma.$disconnect();
  });
  async function fixture(displayName: string) {
    const uid = 'groups-test-' + randomUUID();
    const user = await prisma.user.create({
      data: { firebaseUid: uid, email: uid + '@example.invalid', profile: { create: { displayName } } },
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
    return { userId: user.id, token: await jwt.signAsync({ sub: user.id, sid: session.id }) };
  }
  const call = (token: string, method: string, path: string, body?: unknown) =>
    fetch(base + path, {
      method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  it('creates, joins, shows only names and streaks, and leaves', async () => {
    const a = await fixture('Ann'),
      b = await fixture('Ben');
    await prisma.dailyMetric.create({
      data: { userId: b.userId, date: new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z'), type: 'waterMl', value: 500, unit: 'ml', source: 'manual' },
    });
    const created = await call(a.token, 'POST', '/groups', { name: 'Family' });
    expect(created.status).toBe(201);
    const group = await created.json();
    expect(group).toMatchObject({ name: 'Family', isOwner: true });

    const joined = await call(b.token, 'POST', '/groups/join', { code: group.code.toLowerCase() });
    expect(joined.status).toBe(200);
    const seen = await joined.json();
    expect(seen.isOwner).toBe(false);
    expect(seen.members).toHaveLength(2);
    for (const member of seen.members)
      expect(Object.keys(member).sort()).toEqual(['checkedInToday', 'displayName', 'isMe', 'streak']);
    expect(JSON.stringify(seen)).not.toContain('example.invalid');
    expect(JSON.stringify(seen)).not.toContain('waterMl');

    expect((await call(a.token, 'POST', '/groups/join', { code: 'ZZZZZZ' })).status).toBe(404);

    // Owner leaves: Ben becomes owner; Ben leaves: the group is removed.
    expect((await call(a.token, 'DELETE', `/groups/${group.id}/members/me`)).status).toBe(204);
    expect((await (await call(b.token, 'GET', '/groups')).json())[0].isOwner).toBe(true);
    expect((await call(b.token, 'DELETE', `/groups/${group.id}/members/me`)).status).toBe(204);
    expect(await prisma.group.findUnique({ where: { id: group.id } })).toBeNull();
  });

  it('keeps outsiders out and limits groups per user', async () => {
    const a = await fixture('Cat'),
      c = await fixture('Dan');
    const group = await (await call(a.token, 'POST', '/groups', { name: 'Run club' })).json();
    expect((await call(c.token, 'DELETE', `/groups/${group.id}/members/me`)).status).toBe(404);
    expect((await (await call(c.token, 'GET', '/groups')).json())).toEqual([]);
    for (let i = 1; i < MAX_GROUPS_PER_USER; i++)
      expect((await call(a.token, 'POST', '/groups', { name: 'G' + i })).status).toBe(201);
    expect((await call(a.token, 'POST', '/groups', { name: 'One too many' })).status).toBe(400);
    expect((await call(a.token, 'POST', '/groups', { name: '   ' })).status).toBe(400);
  });
});
