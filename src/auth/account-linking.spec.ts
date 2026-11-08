import { HttpException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service.js';

function makeService() {
  const prisma = {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
    },
    trustedDevice: {
      findUnique: vi.fn().mockResolvedValue(null),
      update: vi.fn(),
    },
    emailOtp: {
      create: vi.fn().mockResolvedValue({ id: 'otp-1' }),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  };
  const firebase = { verifyIdToken: vi.fn(), deleteUser: vi.fn() };
  const mail = { sendOtp: vi.fn() };
  const jwt = { signAsync: vi.fn().mockResolvedValue('access-token') };
  const config = { getOrThrow: () => 'test-pepper' };
  const service = new AuthService(
    prisma as never,
    firebase as never,
    mail as never,
    jwt as never,
    config as never,
  );
  return { service, prisma, firebase, mail };
}

const DEVICE = 'device-0123456789abcdef';

describe('account linking by email (DV-13)', () => {
  it('reuses the existing account when Google and email share a verified address', async () => {
    const { service, prisma, firebase } = makeService();
    firebase.verifyIdToken.mockResolvedValue({
      uid: 'google-uid',
      email: 'alex@example.org',
      email_verified: true,
    });
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      firebaseUid: 'email-uid',
      email: 'alex@example.org',
    });
    prisma.user.update.mockResolvedValue({
      id: 'user-1',
      firebaseUid: 'google-uid',
      email: 'alex@example.org',
    });

    const result = await service.startSession('token', DEVICE, 'web');

    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { firebaseUid: 'google-uid' },
    });
    expect(prisma.user.upsert).not.toHaveBeenCalled();
    expect(result).toMatchObject({ twoFactorRequired: true, challengeId: 'otp-1' });
  });

  it('refuses to link an address Firebase has not verified', async () => {
    const { service, prisma, firebase } = makeService();
    firebase.verifyIdToken.mockResolvedValue({
      uid: 'google-uid',
      email: 'alex@example.org',
      email_verified: false,
    });
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      firebaseUid: 'email-uid',
      email: 'alex@example.org',
    });

    const error = await service
      .startSession('token', DEVICE, 'web', undefined, undefined, undefined, 'zh-Hant')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(409);
    expect((error as HttpException).getResponse()).toMatchObject({
      code: 'email_not_verified',
      message: expect.stringContaining('尚未驗證'),
    });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('creates a new account when the email is new', async () => {
    const { service, prisma, firebase } = makeService();
    firebase.verifyIdToken.mockResolvedValue({
      uid: 'new-uid',
      email: 'new@example.org',
      email_verified: true,
    });
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.upsert.mockResolvedValue({
      id: 'user-2',
      firebaseUid: 'new-uid',
      email: 'new@example.org',
    });

    await service.startSession('token', DEVICE, 'web');

    expect(prisma.user.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { firebaseUid: 'new-uid' } }),
    );
  });
});

describe('sign-in error messages (DV-13)', () => {
  it('turns a disabled Firebase account into a readable 403 in Chinese', async () => {
    const { service, firebase } = makeService();
    firebase.verifyIdToken.mockRejectedValue({ code: 'auth/user-disabled' });

    const error = await service
      .startSession('token', DEVICE, 'web', undefined, undefined, undefined, 'zh-Hant')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(403);
    expect((error as HttpException).getResponse()).toMatchObject({
      code: 'account_disabled',
      message: expect.stringContaining('停用'),
    });
  });

  it('turns a wrong code into a readable 400 in English', async () => {
    const { service, prisma } = makeService();
    prisma.emailOtp.findUnique.mockResolvedValue({
      id: 'otp-1',
      userId: 'user-1',
      codeHash: 'not-the-code',
      attempts: 0,
      usedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      deviceIdHash: 'hash',
      platform: 'web',
    });

    const error = await service
      .verifyCode('otp-1', '000000')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(400);
    expect((error as HttpException).getResponse()).toMatchObject({
      code: 'code_invalid',
      message: expect.stringContaining('code is wrong'),
    });
    expect(prisma.emailOtp.update).toHaveBeenCalledWith({
      where: { id: 'otp-1' },
      data: { attempts: { increment: 1 } },
    });
  });
});
