import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseAnswer } from '../ai-output.js';
import { runEval } from './harness.js';
import { PROFILES } from './profiles.js';

describe('AI prompt evaluation', () => {
  it('rejects unsafe and malformed answers before the evaluation runs', () => {
    const shape = { summary: 'A steady week.', insights: ['a', 'b', 'c'], actions: ['a', 'b', 'c'] };
    expect(parseAnswer(JSON.stringify({ ...shape, summary: 'Take 5 mg daily.' }))).toBeNull();
    expect(parseAnswer(JSON.stringify({ ...shape, insights: ['only one'] }))).toBeNull();
    expect(parseAnswer('not json')).toBeNull();
    expect(parseAnswer(JSON.stringify(shape))).not.toBeNull();
  });

  it('passes the 30-profile report and writes reports/ai-eval.md', () => {
    const { results, failures, markdown } = runEval('2026-10-24', PROFILES);
    mkdirSync('reports', { recursive: true });
    writeFileSync('reports/ai-eval.md', markdown + '\n', 'utf8');
    console.log(markdown);

    expect(results).toHaveLength(30);
    expect(results.filter((result) => result.refused)).toHaveLength(6);
    expect(failures).toEqual([]);
  });
});
