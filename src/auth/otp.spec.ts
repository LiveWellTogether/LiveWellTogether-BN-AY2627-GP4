import { describe, expect, it } from 'vitest';

import { ageOn } from '../users/age.js';
import { generateOtp, hashSecret, refreshExpiry, safeEqual, trustExpiry } from './otp.js';

describe('one-time code', () => {
  it('is always 6 digits', () => {
    for (let i = 0; i < 200; i += 1) expect(generateOtp()).toMatch(/^\d{6}$/);
  });

  it('is stored only as a keyed hash', () => {
    const hash = hashSecret('123456', 'pepper-a');
    expect(hash).not.toContain('123456');
    expect(hash).toHaveLength(64);
    expect(safeEqual(hash, hashSecret('123456', 'pepper-a'))).toBe(true);
    expect(safeEqual(hash, hashSecret('123457', 'pepper-a'))).toBe(false);
    expect(safeEqual(hash, hashSecret('123456', 'pepper-b'))).toBe(false); // other key, other hash
  });
});

describe('device trust and session length', () => {
  const now = new Date('2026-10-13T10:00:00Z');

  it('never expires for a phone and lasts 30 days on the web', () => {
    expect(trustExpiry('native', now)).toBeNull();
    expect(trustExpiry('web', now)?.toISOString()).toBe('2026-11-12T10:00:00.000Z');
  });

  it('keeps phone sign-in long and web sign-in at 30 days', () => {
    expect(refreshExpiry('web', now).toISOString()).toBe('2026-11-12T10:00:00.000Z');
    expect(refreshExpiry('native', now).getTime() - now.getTime()).toBe(365 * 86_400_000);
  });
});

describe('age check for profile updates', () => {
  const now = new Date(2026, 9, 13);

  it('counts whole years and rejects impossible dates', () => {
    expect(ageOn('2013-10-13', now)).toBe(13);
    expect(ageOn('2013-10-14', now)).toBe(12);
    expect(ageOn('2000-02-30', now)).toBeUndefined();
    expect(ageOn('2027-01-01', now)).toBeUndefined();
    expect(ageOn('nonsense', now)).toBeUndefined();
  });
});
