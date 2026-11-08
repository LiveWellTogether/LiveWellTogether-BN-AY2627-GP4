import { describe, expect, it } from 'vitest';
import { streakFrom, todayIn } from './streak.js';

describe('check-in streak', () => {
  it('counts consecutive days ending today', () => {
    const s = streakFrom(['2026-10-17', '2026-10-18', '2026-10-19'], '2026-10-19');
    expect(s).toMatchObject({ current: 3, checkedInToday: true, awards: [3], nextAward: 7 });
  });
  it('keeps the streak in the morning before today is recorded', () => {
    const s = streakFrom(['2026-10-17', '2026-10-18'], '2026-10-19');
    expect(s).toMatchObject({ current: 2, checkedInToday: false, nextAward: 3 });
  });
  it('resets after a missed day', () => {
    expect(streakFrom(['2026-10-15', '2026-10-16', '2026-10-19'], '2026-10-19').current).toBe(1);
    expect(streakFrom(['2026-10-16'], '2026-10-19').current).toBe(0);
  });
  it('crosses month ends', () => {
    expect(streakFrom(['2026-09-30', '2026-10-01'], '2026-10-01').current).toBe(2);
  });
  it('uses the user time zone for today', () => {
    const now = new Date('2026-10-19T20:00:00Z');
    expect(todayIn('Asia/Hong_Kong', now)).toBe('2026-10-20');
    expect(todayIn('Europe/London', now)).toBe('2026-10-19');
  });
});
