import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export const OTP_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;
export const WEB_TRUST_DAYS = 30;
export const ACCESS_TOKEN_SECONDS = 15 * 60;
/** Phone sessions slide forward on every use, so a phone is never signed out by time. */
export const NATIVE_REFRESH_DAYS = 365;

/** A 6 digit code, from a secure random source. */
export function generateOtp(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/** Keyed hash, so codes and tokens are never stored in plain text. */
export function hashSecret(value: string, pepper: string): string {
  return createHmac('sha256', pepper).update(value).digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function newRefreshToken(): string {
  return randomBytes(48).toString('base64url');
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

export type Platform = 'native' | 'web';

/** When a trusted device or refresh token ends. null = never (phone trust only). */
export function trustExpiry(platform: Platform, now: Date): Date | null {
  return platform === 'web' ? addDays(now, WEB_TRUST_DAYS) : null;
}

export function refreshExpiry(platform: Platform, now: Date): Date {
  return addDays(now, platform === 'web' ? WEB_TRUST_DAYS : NATIVE_REFRESH_DAYS);
}
