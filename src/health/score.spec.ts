import { describe, expect, it } from 'vitest';
import { calculateScore } from './score.js';
import { parseDay } from './wellness.service.js';
describe('prototype-v1 score contract', () => {
  it('has no fabricated empty-day score', () => {
    expect(calculateScore({}).value).toBeNull();
  });
  it('does not score the phone metrics that are shown only', () => {
    const shown = { kcalBurned: 2200, distanceM: 5200, restingHeartRate: 58 };
    expect(calculateScore(shown).value).toBeNull();
    expect(calculateScore({ steps: 4000, ...shown }).value).toBe(50);
  });
  it('reweights partial days and distinguishes zero from missing', () => {
    expect(calculateScore({ steps: 4000 }).value).toBe(50);
    expect(calculateScore({ waterMl: 0 }).value).toBe(0);
    expect(calculateScore({ activeMinutes: 30 }).value).toBe(100);
  });
  it('applies the stated component weights', () => {
    expect(
      calculateScore({
        steps: 8000,
        waterMl: 2000,
        lunch: 2,
        sleepHours: 8,
        mood: 5,
      }).value,
    ).toBe(100);
    expect(
      calculateScore({
        steps: 0,
        waterMl: 2000,
        lunch: 2,
        sleepHours: 8,
        mood: 5,
      }).value,
    ).toBe(60);
  });
  it('does not let energy or weight change the score', () => {
    expect(calculateScore({ weightKg: 70, energy: 5 }).value).toBeNull();
  });
  it('rejects impossible dates instead of normalising them', () => {
    expect(() => parseDay('2026-02-30')).toThrow();
    expect(() => parseDay('2026-13-01')).toThrow();
    expect(parseDay('2028-02-29').toISOString()).toContain('2028-02-29');
  });
});
