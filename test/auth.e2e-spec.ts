import { ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { AppModule } from '../src/app.module.js';
import { FirebaseService } from '../src/firebase/firebase.service.js';
import { MailService } from '../src/mail/mail.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

describe('Auth HTTP routes (integration)', () => {
  const testRunId = randomUUID();
  const testUidPrefix = `integration-${testRunId}-`;
  const idTokens = new Map<string, { uid: string; email: string }>();
  const registeredEmails = new Set<string>();
  const sentCodes: string[] = [];

  const firebase = {
    verifyIdToken: vi.fn(async (idToken: string) => {
      const decoded = idTokens.get(idToken);
      if (!decoded) throw new Error('Unknown integration-test token');
      return decoded;
    }),
    passwordResetLink: vi.fn(async (email: string) =>
      registeredEmails.has(email)
        ? 'https://firebase.example/reset?oobCode=test-reset-code'
        : null,
    ),
    deleteUser: vi.fn(async () => undefined),
  };
  const mail = {
    sendOtp: vi.fn(async (_email: string, code: string) => {
      sentCodes.push(code);
    }),
    sendPasswordReset: vi.fn(async () => undefined),
  };

  let app: INestApplication<App>;
  let prisma: PrismaService;

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(FirebaseService)
      .useValue(firebase)
      .overrideProvider(MailService)
      .useValue(mail)
      .compile();

    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await prisma.user.deleteMany({
      where: { firebaseUid: { startsWith: testUidPrefix } },
    });
    idTokens.clear();
    registeredEmails.clear();
    sentCodes.length = 0;
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await prisma.user.deleteMany({
      where: { firebaseUid: { startsWith: testUidPrefix } },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  function createIdentity(name: string) {
    const idToken = `firebase-id-token-${testRunId}-${name}-${randomUUID()}`;
    const uid = `${testUidPrefix}${name}-${randomUUID()}`;
    const email = `${name}-${randomUUID()}@example.test`;
    idTokens.set(idToken, { uid, email });
    registeredEmails.add(email);
    return { idToken, email };
  }

  async function startChallenge(
    name: string,
    deviceId = `device-${randomUUID()}`,
  ) {
    const identity = createIdentity(name);
    const response = await request(app.getHttpServer())
      .post('/auth/session')
      .send({ idToken: identity.idToken, deviceId, platform: 'native' })
      .expect(200);

    expect(response.body).toMatchObject({ twoFactorRequired: true });
    const code = sentCodes.at(-1);
    expect(code).toMatch(/^\d{6}$/);
    return {
      ...identity,
      deviceId,
      challengeId: response.body.challengeId as string,
      code: code as string,
    };
  }

  async function completeChallenge(name: string) {
    const challenge = await startChallenge(name);
    const response = await request(app.getHttpServer())
      .post('/auth/2fa/verify')
      .send({ challengeId: challenge.challengeId, code: challenge.code })
      .expect(200);
    expect(response.body).toMatchObject({
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
      expiresIn: expect.any(Number),
    });
    return {
      ...challenge,
      tokens: response.body as { accessToken: string; refreshToken: string },
    };
  }

  it('requires a code for a new device and trusts it after successful verification', async () => {
    const challenge = await startChallenge('new-device');
    await request(app.getHttpServer())
      .post('/auth/2fa/verify')
      .send({ challengeId: challenge.challengeId, code: challenge.code })
      .expect(200);

    const session = await request(app.getHttpServer())
      .post('/auth/session')
      .send({
        idToken: challenge.idToken,
        deviceId: challenge.deviceId,
        platform: 'native',
      })
      .expect(200);

    expect(session.body).toMatchObject({
      twoFactorRequired: false,
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
    });
    expect(mail.sendOtp).toHaveBeenCalledTimes(1);
  });

  it('rejects a wrong code and rejects the code again after it is used', async () => {
    const challenge = await startChallenge('one-time-code');
    await request(app.getHttpServer())
      .post('/auth/2fa/verify')
      .send({
        challengeId: challenge.challengeId,
        code: challenge.code === '000000' ? '000001' : '000000',
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/auth/2fa/verify')
      .send({ challengeId: challenge.challengeId, code: challenge.code })
      .expect(200);

    await request(app.getHttpServer())
      .post('/auth/2fa/verify')
      .send({ challengeId: challenge.challengeId, code: challenge.code })
      .expect(400);
  });

  it('rotates refresh tokens and revokes the session when an old token is reused', async () => {
    const { deviceId, tokens } = await completeChallenge('rotation');
    const rotated = await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: tokens.refreshToken, deviceId })
      .expect(200);

    expect(rotated.body.refreshToken).not.toBe(tokens.refreshToken);

    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: tokens.refreshToken, deviceId })
      .expect(401);

    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: rotated.body.refreshToken, deviceId })
      .expect(401);
  });

  it('returns the same response for registered and unregistered forgot-password requests', async () => {
    const knownEmail = `known-${randomUUID()}@example.test`;
    registeredEmails.add(knownEmail);
    const unknownEmail = `unknown-${randomUUID()}@example.test`;

    const known = await request(app.getHttpServer())
      .post('/auth/forgot-password')
      .send({ email: knownEmail })
      .expect(204);
    const unknown = await request(app.getHttpServer())
      .post('/auth/forgot-password')
      .send({ email: unknownEmail })
      .expect(204);

    expect(known.text).toBe(unknown.text);
    expect(mail.sendPasswordReset).toHaveBeenCalledTimes(1);
  });

  it('refuses to save a profile for someone under 13', async () => {
    const { tokens } = await completeChallenge('underage');
    const birthDate = new Date();
    birthDate.setFullYear(birthDate.getFullYear() - 12);
    const formattedBirthDate = [
      birthDate.getFullYear(),
      String(birthDate.getMonth() + 1).padStart(2, '0'),
      String(birthDate.getDate()).padStart(2, '0'),
    ].join('-');

    await request(app.getHttpServer())
      .put('/me/profile')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .send({ birthDate: formattedBirthDate })
      .expect(400)
      .expect(({ body }) => {
        expect(body.message).toContain('aged 13 and over');
      });
  });
});
