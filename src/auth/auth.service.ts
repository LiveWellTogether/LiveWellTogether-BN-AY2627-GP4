import {
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';

import { FirebaseService } from '../firebase/firebase.service.js';
import { MailService } from '../mail/mail.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { authError, firebaseErrorCode, type AuthLanguage } from './auth-errors.js';
import { identifyClient } from './client-info.js';
import { isDemoEmail } from '../demo/demo-config.js';
import {
  ACCESS_TOKEN_SECONDS,
  addMinutes,
  generateOtp,
  hashSecret,
  newRefreshToken,
  OTP_MAX_ATTEMPTS,
  OTP_MINUTES,
  refreshExpiry,
  safeEqual,
  trustExpiry,
  type Platform,
} from './otp.js';

export type Tokens = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
};
export type SessionResult =
  | ({ twoFactorRequired: false } & Tokens)
  | {
      twoFactorRequired: true;
      challengeId: string;
      expiresInMinutes: number;
      /** Only for the demo account, with DEMO_MODE on a developer's own computer. */
      demoCode?: string;
    };

@Injectable()
export class AuthService {
  private readonly pepper: string;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(FirebaseService) private readonly firebase: FirebaseService,
    @Inject(MailService) private readonly mail: MailService,
    @Inject(JwtService) private readonly jwt: JwtService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {
    this.pepper = config.getOrThrow<string>('JWT_REFRESH_SECRET');
  }

  /**
   * Step 1 after Firebase sign-in (email + password or Google).
   * A device that already passed 2FA gets tokens at once; any other device gets a code by email.
   */
  async startSession(
    idToken: string,
    deviceId: string,
    platform: Platform,
    userAgent?: string,
    nativeOS?: string,
    modelName?: string,
    language: AuthLanguage = 'en',
  ): Promise<SessionResult> {
    const clientInfo = identifyClient(platform, userAgent, nativeOS, modelName);
    const decoded = await this.firebase
      .verifyIdToken(idToken)
      .catch((error: unknown) => {
        throw authError(firebaseErrorCode(error), language);
      });
    if (!decoded.email) throw authError('email_missing', language);

    const user = await this.resolveUser(decoded, language);

    const deviceIdHash = hashSecret(deviceId, this.pepper);
    const now = new Date();
    const trusted = await this.prisma.trustedDevice.findUnique({
      where: { userId_deviceIdHash: { userId: user.id, deviceIdHash } },
    });
    if (trusted && (trusted.expiresAt === null || trusted.expiresAt > now)) {
      await this.prisma.trustedDevice.update({
        where: { id: trusted.id },
        data: clientInfo,
      });
      return {
        twoFactorRequired: false,
        ...(await this.issueTokens(user.id, deviceIdHash, platform)),
      };
    }

    const code = generateOtp();
    const otp = await this.prisma.emailOtp.create({
      data: {
        userId: user.id,
        codeHash: hashSecret(code, this.pepper),
        ...clientInfo,
        deviceIdHash,
        platform,
        expiresAt: addMinutes(now, OTP_MINUTES),
      },
    });
    // The demo mailbox does not exist: in demo mode the app fills in the code instead.
    if (isDemoEmail(user.email))
      return {
        twoFactorRequired: true,
        challengeId: otp.id,
        expiresInMinutes: OTP_MINUTES,
        demoCode: code,
      };
    await this.mail.sendOtp(user.email, code, OTP_MINUTES);
    return {
      twoFactorRequired: true,
      challengeId: otp.id,
      expiresInMinutes: OTP_MINUTES,
    };
  }

  /**
   * One account per email (DV-13): a Google sign-in and an email sign-in with the same
   * verified address are the same person. The existing row is reused and its firebaseUid
   * is updated instead of failing on the unique email.
   */
  private async resolveUser(
    decoded: { uid: string; email?: string; email_verified?: boolean },
    language: AuthLanguage,
  ) {
    const email = decoded.email as string;
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing && existing.firebaseUid !== decoded.uid) {
      if (!decoded.email_verified)
        throw authError('email_not_verified', language);
      try {
        return await this.prisma.user.update({
          where: { id: existing.id },
          data: { firebaseUid: decoded.uid },
        });
      } catch (error) {
        if ((error as { code?: string }).code !== 'P2002') throw error;
        // Another request linked the same account first: use the winner.
        const linked = await this.prisma.user.findUnique({
          where: { firebaseUid: decoded.uid },
        });
        if (linked) return linked;
        throw error;
      }
    }
    return this.prisma.user.upsert({
      where: { firebaseUid: decoded.uid },
      update: { email },
      create: { firebaseUid: decoded.uid, email, profile: { create: {} } },
    });
  }

  /** Step 2: the user types the emailed code. */
  async verifyCode(
    challengeId: string,
    code: string,
    language: AuthLanguage = 'en',
  ): Promise<Tokens> {
    const otp = await this.prisma.emailOtp.findUnique({
      where: { id: challengeId },
    });
    const now = new Date();
    if (
      !otp ||
      otp.usedAt ||
      otp.expiresAt < now ||
      otp.attempts >= OTP_MAX_ATTEMPTS
    ) {
      throw authError('code_invalid', language);
    }
    if (!safeEqual(otp.codeHash, hashSecret(code, this.pepper))) {
      await this.prisma.emailOtp.update({
        where: { id: otp.id },
        data: { attempts: { increment: 1 } },
      });
      throw authError('code_invalid', language);
    }
    await this.prisma.emailOtp.update({
      where: { id: otp.id },
      data: { usedAt: now },
    });

    const platform = otp.platform as Platform;
    const clientInfo = {
      browser: otp.browser,
      operatingSystem: otp.operatingSystem,
      modelName: otp.modelName,
    };
    await this.prisma.trustedDevice.upsert({
      where: {
        userId_deviceIdHash: {
          userId: otp.userId,
          deviceIdHash: otp.deviceIdHash,
        },
      },
      update: {
        platform,
        expiresAt: trustExpiry(platform, now),
        ...clientInfo,
      },
      create: {
        userId: otp.userId,
        deviceIdHash: otp.deviceIdHash,
        platform,
        expiresAt: trustExpiry(platform, now),
        ...clientInfo,
      },
    });
    return this.issueTokens(otp.userId, otp.deviceIdHash, platform);
  }

  /** Swaps a refresh token for a new pair. The old one stops working at once (rotation). */
  async refresh(
    refreshToken: string,
    deviceId: string,
    language: AuthLanguage = 'en',
  ): Promise<Tokens> {
    const tokenHash = hashSecret(refreshToken, this.pepper);
    const row = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
    });
    const now = new Date();
    if (
      !row ||
      row.revokedAt ||
      row.expiresAt < now ||
      !safeEqual(row.deviceIdHash, hashSecret(deviceId, this.pepper))
    ) {
      // A reused or unknown token may mean theft: end every session of that user.
      if (row && row.revokedAt) await this.revokeAll(row.userId);
      throw authError('session_expired', language);
    }
    await this.prisma.refreshToken.update({
      where: { id: row.id },
      data: { revokedAt: now },
    });
    const platform = row.platform as Platform;
    // Web: the 30 days run from the first sign-in and never slide. Phone: a fresh long period each time.
    return this.issueTokens(
      row.userId,
      row.deviceIdHash,
      platform,
      platform === 'web' ? row.expiresAt : undefined,
    );
  }

  async logout(refreshToken: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: {
        tokenHash: hashSecret(refreshToken, this.pepper),
        revokedAt: null,
      },
      data: { revokedAt: new Date() },
    });
  }

  /** Signs the user out everywhere and forgets every trusted device. */
  async revokeAll(userId: string): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      }),
      this.prisma.trustedDevice.deleteMany({ where: { userId } }),
      this.prisma.emailOtp.updateMany({
        where: { userId, usedAt: null },
        data: { usedAt: now },
      }),
    ]);
  }

  async listDevices(
    userId: string,
    currentDeviceIdHash: string,
    userAgent?: string,
  ) {
    if (userAgent) {
      // Enrich the current browser's old record without requiring another sign-in.
      const info = identifyClient('web', userAgent);
      if (info.browser || info.operatingSystem)
        await this.prisma.trustedDevice.updateMany({
          where: { userId, deviceIdHash: currentDeviceIdHash, platform: 'web' },
          data: info,
        });
    }
    const devices = await this.prisma.trustedDevice.findMany({
      where: {
        userId,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        platform: true,
        browser: true,
        operatingSystem: true,
        modelName: true,
        createdAt: true,
        expiresAt: true,
        deviceIdHash: true,
      },
    });
    // Never send the device identifier or its hash to the client.
    return devices.map(({ deviceIdHash, ...device }) => ({
      ...device,
      current: deviceIdHash === currentDeviceIdHash,
    }));
  }

  async removeDevice(userId: string, id: string): Promise<void> {
    const device = await this.prisma.trustedDevice.findFirst({
      where: { id, userId },
    });
    if (!device) throw new NotFoundException('Device not found');
    const now = new Date();
    const where = { userId, deviceIdHash: device.deviceIdHash };
    await this.prisma.$transaction([
      this.prisma.trustedDevice.deleteMany({ where: { id, userId } }),
      this.prisma.refreshToken.updateMany({
        where: { ...where, revokedAt: null },
        data: { revokedAt: now },
      }),
      this.prisma.emailOtp.updateMany({
        where: { ...where, usedAt: null },
        data: { usedAt: now },
      }),
    ]);
  }

  /** Always succeeds from the caller's point of view, so nobody can find out which emails are registered. */
  async forgotPassword(email: string): Promise<void> {
    const link = await this.firebase.passwordResetLink(email).catch(() => null);
    if (!link) return;
    const oobCode = new URL(link).searchParams.get('oobCode');
    if (!oobCode) return;
    const webUrl = this.config
      .getOrThrow<string>('APP_WEB_URL')
      .replace(/\/$/, '');
    await this.mail.sendPasswordReset(
      email,
      `${webUrl}/reset-password?oobCode=${encodeURIComponent(oobCode)}`,
    );
  }

  private async issueTokens(
    userId: string,
    deviceIdHash: string,
    platform: Platform,
    fixedExpiry?: Date,
  ): Promise<Tokens> {
    const now = new Date();
    const refreshToken = newRefreshToken();
    const session = await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash: hashSecret(refreshToken, this.pepper),
        deviceIdHash,
        platform,
        expiresAt: fixedExpiry ?? refreshExpiry(platform, now),
      },
    });
    const accessToken = await this.jwt.signAsync(
      { sub: userId, sid: session.id },
      { expiresIn: ACCESS_TOKEN_SECONDS },
    );
    return { accessToken, refreshToken, expiresIn: ACCESS_TOKEN_SECONDS };
  }
}
