import { BadRequestException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';

import { FirebaseService } from '../firebase/firebase.service.js';
import { MailService } from '../mail/mail.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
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

export type Tokens = { accessToken: string; refreshToken: string; expiresIn: number };
export type SessionResult =
  | ({ twoFactorRequired: false } & Tokens)
  | { twoFactorRequired: true; challengeId: string; expiresInMinutes: number };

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
  async startSession(idToken: string, deviceId: string, platform: Platform): Promise<SessionResult> {
    const decoded = await this.firebase.verifyIdToken(idToken).catch(() => {
      throw new UnauthorizedException('Invalid sign-in token');
    });
    if (!decoded.email) throw new UnauthorizedException('The account has no email address');

    const user = await this.prisma.user.upsert({
      where: { firebaseUid: decoded.uid },
      update: { email: decoded.email },
      create: { firebaseUid: decoded.uid, email: decoded.email, profile: { create: {} } },
    });

    const deviceIdHash = hashSecret(deviceId, this.pepper);
    const now = new Date();
    const trusted = await this.prisma.trustedDevice.findUnique({
      where: { userId_deviceIdHash: { userId: user.id, deviceIdHash } },
    });
    if (trusted && (trusted.expiresAt === null || trusted.expiresAt > now)) {
      return { twoFactorRequired: false, ...(await this.issueTokens(user.id, deviceIdHash, platform)) };
    }

    const code = generateOtp();
    const otp = await this.prisma.emailOtp.create({
      data: {
        userId: user.id,
        codeHash: hashSecret(code, this.pepper),
        deviceIdHash,
        platform,
        expiresAt: addMinutes(now, OTP_MINUTES),
      },
    });
    await this.mail.sendOtp(user.email, code, OTP_MINUTES);
    return { twoFactorRequired: true, challengeId: otp.id, expiresInMinutes: OTP_MINUTES };
  }

  /** Step 2: the user types the emailed code. */
  async verifyCode(challengeId: string, code: string): Promise<Tokens> {
    const otp = await this.prisma.emailOtp.findUnique({ where: { id: challengeId } });
    const now = new Date();
    if (!otp || otp.usedAt || otp.expiresAt < now || otp.attempts >= OTP_MAX_ATTEMPTS) {
      throw new BadRequestException('The code is wrong or has expired');
    }
    if (!safeEqual(otp.codeHash, hashSecret(code, this.pepper))) {
      await this.prisma.emailOtp.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
      throw new BadRequestException('The code is wrong or has expired');
    }
    await this.prisma.emailOtp.update({ where: { id: otp.id }, data: { usedAt: now } });

    const platform = otp.platform as Platform;
    await this.prisma.trustedDevice.upsert({
      where: { userId_deviceIdHash: { userId: otp.userId, deviceIdHash: otp.deviceIdHash } },
      update: { platform, expiresAt: trustExpiry(platform, now) },
      create: { userId: otp.userId, deviceIdHash: otp.deviceIdHash, platform, expiresAt: trustExpiry(platform, now) },
    });
    return this.issueTokens(otp.userId, otp.deviceIdHash, platform);
  }

  /** Swaps a refresh token for a new pair. The old one stops working at once (rotation). */
  async refresh(refreshToken: string, deviceId: string): Promise<Tokens> {
    const tokenHash = hashSecret(refreshToken, this.pepper);
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash } });
    const now = new Date();
    if (!row || row.revokedAt || row.expiresAt < now || !safeEqual(row.deviceIdHash, hashSecret(deviceId, this.pepper))) {
      // A reused or unknown token may mean theft: end every session of that user.
      if (row && row.revokedAt) await this.revokeAll(row.userId);
      throw new UnauthorizedException('Please sign in again');
    }
    await this.prisma.refreshToken.update({ where: { id: row.id }, data: { revokedAt: now } });
    const platform = row.platform as Platform;
    // Web: the 30 days run from the first sign-in and never slide. Phone: a fresh long period each time.
    return this.issueTokens(row.userId, row.deviceIdHash, platform, platform === 'web' ? row.expiresAt : undefined);
  }

  async logout(refreshToken: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: hashSecret(refreshToken, this.pepper), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  /** Signs the user out everywhere and forgets every trusted device. */
  async revokeAll(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.prisma.trustedDevice.deleteMany({ where: { userId } });
  }

  /** Always succeeds from the caller's point of view, so nobody can find out which emails are registered. */
  async forgotPassword(email: string): Promise<void> {
    const link = await this.firebase.passwordResetLink(email).catch(() => null);
    if (!link) return;
    const oobCode = new URL(link).searchParams.get('oobCode');
    if (!oobCode) return;
    const webUrl = this.config.getOrThrow<string>('APP_WEB_URL').replace(/\/$/, '');
    await this.mail.sendPasswordReset(email, `${webUrl}/reset-password?oobCode=${encodeURIComponent(oobCode)}`);
  }

  private async issueTokens(
    userId: string,
    deviceIdHash: string,
    platform: Platform,
    fixedExpiry?: Date,
  ): Promise<Tokens> {
    const now = new Date();
    const refreshToken = newRefreshToken();
    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash: hashSecret(refreshToken, this.pepper),
        deviceIdHash,
        platform,
        expiresAt: fixedExpiry ?? refreshExpiry(platform, now),
      },
    });
    const accessToken = await this.jwt.signAsync({ sub: userId }, { expiresIn: ACCESS_TOKEN_SECONDS });
    return { accessToken, refreshToken, expiresIn: ACCESS_TOKEN_SECONDS };
  }
}
