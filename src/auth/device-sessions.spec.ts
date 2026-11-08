import { describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { FirebaseService } from '../firebase/firebase.service.js';
import type { MailService } from '../mail/mail.service.js';
import type { JwtService } from '@nestjs/jwt';
import type { ConfigService } from '@nestjs/config';
import type { ExecutionContext } from '@nestjs/common';

function fixture() {
  const prisma = {
    trustedDevice: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      deleteMany: vi.fn(),
    },
    refreshToken: { findUnique: vi.fn(), updateMany: vi.fn() },
    emailOtp: { updateMany: vi.fn() },
    $transaction: vi.fn(async (operations: unknown[]) =>
      Promise.all(operations),
    ),
  };
  const service = new AuthService(
    prisma as unknown as PrismaService,
    {} as FirebaseService,
    {} as MailService,
    {} as JwtService,
    { getOrThrow: () => 'test-pepper' } as unknown as ConfigService,
  );
  return { prisma, service };
}

describe('trusted device management', () => {
  it('only queries the authenticated user and does not expose device hashes', async () => {
    const { prisma, service } = fixture();
    prisma.trustedDevice.findMany.mockResolvedValue([
      {
        id: 'device',
        platform: 'web',
        createdAt: new Date(),
        expiresAt: null,
        deviceIdHash: 'secret',
      },
    ]);
    const result = await service.listDevices('user', 'secret');
    expect(prisma.trustedDevice.findMany.mock.calls[0][0].where.userId).toBe(
      'user',
    );
    expect(result[0].current).toBe(true);
    expect(result[0]).not.toHaveProperty('deviceIdHash');
  });
  it('cannot remove a device belonging to another user', async () => {
    const { prisma, service } = fixture();
    prisma.trustedDevice.findFirst.mockResolvedValue(null);
    await expect(
      service.removeDevice('user', 'foreign-device'),
    ).rejects.toThrow('Device not found');
    expect(prisma.trustedDevice.findFirst).toHaveBeenCalledWith({
      where: { id: 'foreign-device', userId: 'user' },
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
  it('removes trust, revokes sessions and invalidates pending codes for that device', async () => {
    const { prisma, service } = fixture();
    prisma.trustedDevice.findFirst.mockResolvedValue({
      id: 'device',
      deviceIdHash: 'hash',
    });
    await service.removeDevice('user', 'device');
    expect(prisma.trustedDevice.deleteMany).toHaveBeenCalledWith({
      where: { id: 'device', userId: 'user' },
    });
    expect(prisma.refreshToken.updateMany.mock.calls[0][0].where).toEqual({
      userId: 'user',
      deviceIdHash: 'hash',
      revokedAt: null,
    });
    expect(prisma.emailOtp.updateMany.mock.calls[0][0].where).toEqual({
      userId: 'user',
      deviceIdHash: 'hash',
      usedAt: null,
    });
    expect(prisma.$transaction).toHaveBeenCalledOnce();
  });
  it('logout-all revokes every session and trust record for that user only', async () => {
    const { prisma, service } = fixture();
    await service.revokeAll('user');
    expect(prisma.refreshToken.updateMany.mock.calls[0][0].where).toEqual({
      userId: 'user',
      revokedAt: null,
    });
    expect(prisma.trustedDevice.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user' },
    });
    expect(prisma.emailOtp.updateMany.mock.calls[0][0].where).toEqual({
      userId: 'user',
      usedAt: null,
    });
  });
});

describe('access token revocation', () => {
  async function check(
    session: unknown,
    payload = { sub: 'user', sid: 'session' },
  ) {
    const jwt = { verifyAsync: vi.fn().mockResolvedValue(payload) };
    const prisma = {
      refreshToken: { findUnique: vi.fn().mockResolvedValue(session) },
    };
    const guard = new JwtAuthGuard(
      jwt as unknown as JwtService,
      prisma as unknown as PrismaService,
    );
    const request = { headers: { authorization: 'Bearer test' } };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return guard.canActivate(context);
  }
  const active = {
    userId: 'user',
    deviceIdHash: 'hash',
    revokedAt: null,
    expiresAt: new Date('2099-01-01'),
  };
  it('accepts an active session', async () => {
    expect(await check(active)).toBe(true);
  });
  it.each([
    ['revoked', { ...active, revokedAt: new Date() }],
    ['expired', { ...active, expiresAt: new Date('2000-01-01') }],
    ['missing', null],
    ['another user', { ...active, userId: 'other' }],
  ])(
    'rejects %s sessions even when the JWT signature is valid',
    async (_, session) => {
      await expect(check(session)).rejects.toThrow();
    },
  );
});
