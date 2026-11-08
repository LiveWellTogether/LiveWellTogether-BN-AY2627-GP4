import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import type { INestApplication } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { MailService } from '../mail/mail.service.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { hashSecret } from './otp.js';

// Explicit opt-in: creates only uniquely named fixture users in the local Docker DB.
describe.skipIf(process.env.RUN_DEVICE_DB_TESTS !== '1')(
  'device sessions with PostgreSQL and HTTP',
  () => {
    let app: INestApplication;
    let prisma: PrismaService;
    let service: AuthService;
    let base: string;
    let uid: string;
    let email: string;
    const pepper = 'device-integration-test-pepper';
    const fixtureIds: string[] = [];
    let lastCode = '';
    const mail = {
      sendOtp: async (_email: string, code: string) => {
        lastCode = code;
      },
    };
    beforeAll(async () => {
      process.loadEnvFile('.env');
      prisma = new PrismaService();
      const module = await Test.createTestingModule({
        controllers: [AuthController],
        providers: [
          AuthService,
          JwtAuthGuard,
          { provide: PrismaService, useValue: prisma },
          {
            provide: JwtService,
            useValue: new JwtService({
              secret: 'integration-only-access-secret',
            }),
          },
          { provide: ConfigService, useValue: { getOrThrow: () => pepper } },
          {
            provide: FirebaseService,
            useValue: { verifyIdToken: async () => ({ uid, email }) },
          },
          { provide: MailService, useValue: mail },
        ],
      }).compile();
      app = module.createNestApplication();
      await app.listen(0, '127.0.0.1');
      base = await app.getUrl();
      service = module.get(AuthService);
    });
    afterAll(async () => {
      if (prisma)
        await prisma.user.deleteMany({ where: { id: { in: fixtureIds } } });
      if (app) await app.close();
      if (prisma) await prisma.$disconnect();
    });
    async function fixture() {
      uid = 'device-test-' + randomUUID();
      email = uid + '@example.invalid';
      const user = await prisma.user.create({
        data: { firebaseUid: uid, email },
      });
      fixtureIds.push(user.id);
      const deviceIds = [randomUUID(), randomUUID()];
      const devices = await Promise.all(
        deviceIds.map((deviceId) =>
          prisma.trustedDevice.create({
            data: {
              userId: user.id,
              deviceIdHash: hashSecret(deviceId, pepper),
              platform: 'web',
              expiresAt: new Date(Date.now() + 86400000),
            },
          }),
        ),
      );
      const sessions = await Promise.all(
        deviceIds.map((deviceId) =>
          service.startSession('mock-firebase-token', deviceId, 'web'),
        ),
      );
      const tokens = sessions.map((session) => {
        if (session.twoFactorRequired)
          throw new Error('Expected trusted session');
        return session;
      });
      return { user, devices, deviceIds, tokens };
    }
    function request(path: string, token: string, method = 'GET') {
      return fetch(base + path, {
        method,
        headers: { Authorization: 'Bearer ' + token },
      });
    }
    it('enriches only the current web device from the request browser', async () => {
      const { devices, tokens } = await fixture();
      const response = await fetch(base + '/auth/devices', {
        headers: {
          Authorization: 'Bearer ' + tokens[0].accessToken,
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0) Chrome/141.0 Safari/537.36 Edg/141.0',
        },
      });
      const listed = await response.json();
      expect(
        listed.find((d: { id: string }) => d.id === devices[0].id).browser,
      ).toBe('Edge 141');
      expect(
        listed.find((d: { id: string }) => d.id === devices[0].id)
          .operatingSystem,
      ).toBe('Windows');
      expect(
        listed.find((d: { id: string }) => d.id === devices[1].id).browser,
      ).toBeNull();
    });
    it('preserves browser or native metadata through email 2FA', async () => {
      for (const platform of ['web', 'native'] as const) {
        await fixture();
        const result = await service.startSession(
          'mock-firebase-token',
          randomUUID(),
          platform,
          'Mozilla/5.0 (iPhone) Version/18.0 Mobile/15E148 Safari/604.1',
          'ios',
          'iPhone 16',
        );
        if (!result.twoFactorRequired)
          throw new Error('Expected new device verification');
        const tokens = await service.verifyCode(result.challengeId, lastCode);
        const response = await request('/auth/devices', tokens.accessToken);
        const current = (await response.json()).find(
          (d: { current: boolean }) => d.current,
        );
        if (platform === 'web') {
          expect(current.browser).toBe('Safari 18');
          expect(current.operatingSystem).toBe('iPhone (iOS)');
        } else {
          expect(current.modelName).toBe('iPhone 16');
          expect(current.operatingSystem).toBe('iOS');
          expect(current.browser).toBeNull();
        }
      }
    });
    it('removes a device, blocks its access and refresh tokens, and requests 2FA next time', async () => {
      const { devices, deviceIds, tokens } = await fixture();
      const listed = await request('/auth/devices', tokens[0].accessToken);
      const body = await listed.json();
      expect(listed.status).toBe(200);
      expect(body.filter((d: { current: boolean }) => d.current)).toHaveLength(
        1,
      );
      expect(JSON.stringify(body)).not.toContain('deviceIdHash');
      expect(
        (
          await request(
            '/auth/devices/' + devices[1].id,
            tokens[0].accessToken,
            'DELETE',
          )
        ).status,
      ).toBe(204);
      expect(
        (await request('/auth/devices', tokens[1].accessToken)).status,
      ).toBe(401);
      await expect(
        service.refresh(tokens[1].refreshToken, deviceIds[1]),
      ).rejects.toThrow();
      expect(
        (await service.startSession('mock-firebase-token', deviceIds[1], 'web'))
          .twoFactorRequired,
      ).toBe(true);
    });
    it('logout-all immediately blocks access and refresh for both devices', async () => {
      const { deviceIds, tokens } = await fixture();
      expect(
        (await request('/auth/logout-all', tokens[0].accessToken, 'POST'))
          .status,
      ).toBe(204);
      for (let i = 0; i < tokens.length; i++) {
        expect(
          (await request('/auth/devices', tokens[i].accessToken)).status,
        ).toBe(401);
        await expect(
          service.refresh(tokens[i].refreshToken, deviceIds[i]),
        ).rejects.toThrow();
        expect(
          (
            await service.startSession(
              'mock-firebase-token',
              deviceIds[i],
              'web',
            )
          ).twoFactorRequired,
        ).toBe(true);
      }
    });
  },
);
