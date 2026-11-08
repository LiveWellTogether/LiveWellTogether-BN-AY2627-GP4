import { createHash } from 'node:crypto';
import type { AiSummary } from './ai-summary.js';

/**
 * Everything an AI report is made from, as far as freshness is concerned (DV-42).
 *
 * The period is part of it because "the same data" only means the same report while the report
 * still covers the same seven days: one day later the window has moved, so the user is asking a
 * different question.
 *
 * The language is deliberately **not** part of it. Switching the app language must not cost the user
 * a second credit for the same week, so a switch shows the report we already have - written in the
 * language it was made in, which the response reports in `language` so the client can label it.
 */
export type AnalysisInput = {
  periodStart: string;
  periodEnd: string;
  summary: AiSummary;
};

/** JSON with sorted object keys, so key order can never change the fingerprint. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const parts = Object.keys(record)
      .sort()
      .filter((key) => record[key] !== undefined)
      .map((key) => JSON.stringify(key) + ':' + canonical(record[key]));
    return '{' + parts.join(',') + '}';
  }
  return JSON.stringify(value ?? null);
}

/**
 * Fingerprint of one analysis request. Two presses with the same data and period give the same
 * fingerprint, so the second one can show the saved report instead of spending a credit.
 */
export function analysisFingerprint(input: AnalysisInput): string {
  return createHash('sha256').update(canonical(input)).digest('hex');
}
