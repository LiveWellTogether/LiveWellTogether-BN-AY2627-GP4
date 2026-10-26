import { describe, expect, it } from 'vitest';
import { analysisFingerprint, type AnalysisInput } from './ai-freshness.js';
import { buildSummary } from './ai-summary.js';

const TODAY = '2026-10-19';
const rows = [
  { date: '2026-10-12', type: 'steps', value: 8000 },
  { date: '2026-10-13', type: 'steps', value: 9000 },
  { date: '2026-10-13', type: 'sleepHours', value: 7 },
];
const profile = { age: 30, stepGoal: 8000, mainGoal: 'keep_fit' };

function input(over: Partial<AnalysisInput> = {}): AnalysisInput {
  const built = buildSummary(rows, TODAY, profile);
  return { periodStart: built.periodStart, periodEnd: built.periodEnd, language: 'en', summary: built.summary, ...over };
}

describe('analysis fingerprint', () => {
  it('is the same for the same data, period and language', () => {
    expect(analysisFingerprint(input())).toBe(analysisFingerprint(input()));
    expect(analysisFingerprint(input())).toMatch(/^[0-9a-f]{64}$/);
  });

  it('does not depend on the order of keys in the summary', () => {
    const built = buildSummary(rows, TODAY, profile);
    const reversed = Object.fromEntries(Object.entries(built.summary).reverse());
    expect(analysisFingerprint(input({ summary: reversed as typeof built.summary }))).toBe(
      analysisFingerprint(input()),
    );
  });

  it('changes when a recorded value changes', () => {
    const changed = [...rows.slice(0, 2), { date: '2026-10-13', type: 'sleepHours', value: 6.5 }];
    const built = buildSummary(changed, TODAY, profile);
    expect(analysisFingerprint(input({ summary: built.summary }))).not.toBe(analysisFingerprint(input()));
  });

  it('changes when a day is added', () => {
    const more = [...rows, { date: '2026-10-14', type: 'steps', value: 5000 }];
    const built = buildSummary(more, TODAY, profile);
    expect(analysisFingerprint(input({ summary: built.summary }))).not.toBe(analysisFingerprint(input()));
  });

  it('changes when the language changes, because the wording of the report does', () => {
    expect(analysisFingerprint(input({ language: 'zh-Hant' }))).not.toBe(analysisFingerprint(input()));
  });

  it('changes when the period moves, even when every day entry is identical', () => {
    const base = input();
    expect(analysisFingerprint({ ...base, periodStart: '2026-10-13', periodEnd: '2026-10-19' })).not.toBe(
      analysisFingerprint(base),
    );
  });

  it('ignores a missing main goal the same way as an absent one', () => {
    const without = buildSummary(rows, TODAY, { age: 30, stepGoal: 8000 });
    const withUndefined = buildSummary(rows, TODAY, { age: 30, stepGoal: 8000, mainGoal: undefined });
    expect(analysisFingerprint(input({ summary: without.summary }))).toBe(
      analysisFingerprint(input({ summary: withUndefined.summary })),
    );
  });
});
