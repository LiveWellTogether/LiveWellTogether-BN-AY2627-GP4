import { describe, expect, it } from 'vitest';
import { summarise, summaryWindow } from './summary.js';

describe('weekly and monthly step summary', () => {
  it('covers exactly the range, ending today', () => {
    expect(summaryWindow('week', '2026-03-02')).toEqual({
      days: 7,
      from: '2026-02-24',
      to: '2026-03-02',
    });
    expect(summaryWindow('month', '2026-03-02')).toEqual({
      days: 30,
      from: '2026-02-01',
      to: '2026-03-02',
    });
  });

  it('crosses month and year ends', () => {
    expect(summaryWindow('week', '2027-01-03').from).toBe('2026-12-28');
    expect(summaryWindow('month', '2026-03-01').from).toBe('2026-01-31');
  });

  it('sums the recorded days and divides by the length of the range', () => {
    const steps = new Map([
      ['2026-03-02', 9000],
      ['2026-03-01', 3000],
    ]);
    const summary = summarise('week', '2026-03-02', steps);
    expect(summary.totalSteps).toBe(12000);
    expect(summary.dailyAverage).toBe(Math.round(12000 / 7));
    expect(summary.daysRecorded).toBe(2);
    expect(summary.bestDay).toEqual({ date: '2026-03-02', steps: 9000 });
    expect(summary.series).toHaveLength(7);
    expect(summary.series.at(-1)).toEqual({ date: '2026-03-02', steps: 9000 });
  });

  it('returns a zero summary instead of inventing a score when nothing is recorded', () => {
    const summary = summarise('week', '2026-03-02', new Map());
    expect(summary.totalSteps).toBe(0);
    expect(summary.dailyAverage).toBe(0);
    expect(summary.daysRecorded).toBe(0);
    expect(summary.bestDay).toBeNull();
    expect(summary.series.every((point) => point.steps === null)).toBe(true);
  });

  it('keeps the earliest day when two days have the same steps', () => {
    const summary = summarise(
      'week',
      '2026-03-02',
      new Map([
        ['2026-03-01', 5000],
        ['2026-02-27', 5000],
      ]),
    );
    expect(summary.bestDay).toEqual({ date: '2026-02-27', steps: 5000 });
  });

  it('ignores days outside the range', () => {
    const summary = summarise(
      'week',
      '2026-03-02',
      new Map([
        ['2026-02-23', 99999],
        ['2026-03-03', 99999],
        ['2026-03-02', 100],
      ]),
    );
    expect(summary.totalSteps).toBe(100);
    expect(summary.bestDay).toEqual({ date: '2026-03-02', steps: 100 });
  });
});
