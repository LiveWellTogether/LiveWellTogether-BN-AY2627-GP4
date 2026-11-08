import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { PrismaService } from '../prisma/prisma.service.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { WellnessService } from '../health/wellness.service.js';
import { CareController } from './care.controller.js';
import { CareService, MAX_CARE_CHEERS_PER_DAY, MAX_CARE_LINKS } from './care.service.js';

describe.skipIf(process.env.RUN_WELLNESS_DB_TESTS !== '1')('family care HTTP and local PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let base: string;
  const users: string[] = [];
  beforeAll(async () => {
    process.loadEnvFile('.env');
    prisma = new PrismaService();
    jwt = new JwtService({ secret: 'care-tests-only' });
    const module = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }])],
      controllers: [CareController],
      providers: [
        CareService,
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
    if (prisma) await prisma.user.deleteMany({ where: { id: { in: users } } });
    if (app) await app.close();
    if (prisma) await prisma.$disconnect();
  });
  async function fixture(displayName: string) {
    const uid = 'care-test-' + randomUUID();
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
  async function link(a: { token: string }, b: { token: string }, aShares: boolean, bShares: boolean) {
    const invite = await (await call(a.token, 'POST', '/care/invites', { share: aShares })).json();
    const res = await call(b.token, 'POST', '/care/accept', { code: invite.code, share: bShares });
    expect(res.status).toBe(200);
    return res.json();
  }

  it('asks each person for consent: sharing must be stated, it has no default', async () => {
    const a = await fixture('Amy');
    expect((await call(a.token, 'POST', '/care/invites', {})).status).toBe(400);
    const invite = await (await call(a.token, 'POST', '/care/invites', { share: true })).json();
    const b = await fixture('Ben');
    expect((await call(b.token, 'POST', '/care/accept', { code: invite.code })).status).toBe(400);
  });

  it('shows check-in status and streak only for a person who shares, never health values', async () => {
    const mum = await fixture('Mum');
    const son = await fixture('Son');
    await prisma.dailyMetric.create({
      data: {
        userId: mum.userId,
        date: new Date(new Date().toISOString().slice(0, 10)),
        type: 'steps',
        value: 4321,
        unit: 'count',
        source: 'manual',
      },
    });
    const sonView = await link(mum, son, true, false);
    expect(sonView.partner).toMatchObject({ displayName: 'Mum', shares: true, streak: expect.any(Number) });
    expect(JSON.stringify(sonView)).not.toContain('4321');
    expect(JSON.stringify(sonView)).not.toContain(mum.userId);
    const mumView = (await (await call(mum.token, 'GET', '/care')).json()).links[0];
    expect(mumView.partner).toMatchObject({ displayName: 'Son', shares: false, streak: null, checkedInToday: null });
  });

  it('lets each side stop sharing at any time', async () => {
    const a = await fixture('A');
    const b = await fixture('B');
    const view = await link(a, b, true, true);
    await call(a.token, 'PUT', `/care/links/${view.id}/share`, { share: false });
    const after = (await (await call(b.token, 'GET', '/care')).json()).links[0];
    expect(after.partner).toMatchObject({ shares: false, streak: null });
  });

  it('uses a code once, refuses your own code and keeps strangers out', async () => {
    const a = await fixture('A');
    const b = await fixture('B');
    const c = await fixture('C');
    const invite = await (await call(a.token, 'POST', '/care/invites', { share: true })).json();
    expect((await call(a.token, 'POST', '/care/accept', { code: invite.code, share: true })).status).toBe(400);
    expect((await call(b.token, 'POST', '/care/accept', { code: invite.code.toLowerCase(), share: true })).status).toBe(200);
    expect((await call(c.token, 'POST', '/care/accept', { code: invite.code, share: true })).status).toBe(404);
    const linkId = (await (await call(a.token, 'GET', '/care')).json()).links[0].id;
    expect((await call(c.token, 'PUT', `/care/links/${linkId}/share`, { share: true })).status).toBe(404);
    expect((await call(c.token, 'DELETE', `/care/links/${linkId}`)).status).toBe(404);
  });

  it('refuses an expired code', async () => {
    const a = await fixture('A');
    const b = await fixture('B');
    const invite = await (await call(a.token, 'POST', '/care/invites', { share: true })).json();
    await prisma.careInvite.update({ where: { code: invite.code }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await call(b.token, 'POST', '/care/accept', { code: invite.code, share: true })).status).toBe(404);
  });

  it('allows preset cheers only, a few a day', async () => {
    const a = await fixture('A');
    const b = await fixture('B');
    const view = await link(a, b, true, true);
    expect((await call(a.token, 'POST', `/care/links/${view.id}/cheers`, { message: 'free text' })).status).toBe(400);
    for (let i = 0; i < MAX_CARE_CHEERS_PER_DAY; i++)
      expect((await call(a.token, 'POST', `/care/links/${view.id}/cheers`, { message: 'keep_going' })).status).toBe(200);
    expect((await call(a.token, 'POST', `/care/links/${view.id}/cheers`, { message: 'keep_going' })).status).toBe(429);
    const seen = (await (await call(b.token, 'GET', '/care')).json()).links[0].cheers;
    expect(seen[0]).toMatchObject({ fromMe: false, message: 'keep_going' });
  });

  it(`limits a person to ${MAX_CARE_LINKS} links and removes a link for both sides`, async () => {
    const me = await fixture('Me');
    const others = await Promise.all(Array.from({ length: MAX_CARE_LINKS }, (_, i) => fixture('P' + i)));
    for (const other of others) await link(me, other, true, true);
    expect((await call(me.token, 'POST', '/care/invites', { share: true })).status).toBe(400);
    const first = (await (await call(me.token, 'GET', '/care')).json()).links[0];
    expect((await call(others[0].token, 'DELETE', `/care/links/${first.id}`)).status).toBe(204);
    expect((await (await call(me.token, 'GET', '/care')).json()).links).toHaveLength(MAX_CARE_LINKS - 1);
  });

  it('deletes links, invites and cheers with the account', async () => {
    const a = await fixture('A');
    const b = await fixture('B');
    const view = await link(a, b, true, true);
    await call(a.token, 'POST', `/care/links/${view.id}/cheers`, { message: 'proud' });
    await call(a.token, 'POST', '/care/invites', { share: false });
    await prisma.user.delete({ where: { id: a.userId } });
    expect(await prisma.careLink.count({ where: { id: view.id } })).toBe(0);
    expect(await prisma.careCheer.count({ where: { fromUserId: a.userId } })).toBe(0);
    expect(await prisma.careInvite.count({ where: { fromUserId: a.userId } })).toBe(0);
  });
});
