import { parseAnswer } from '../ai-output.js';
import { buildMessages } from '../ai-prompt.js';
import { buildSummary } from '../ai-summary.js';
import { AI_MIN_AGE } from '../ai.service.js';
import { profileRows, type EvalKind, type EvalLanguage, type EvalProfile } from './profiles.js';

export interface EvalChecks {
  prompt: boolean;
  privacy: boolean;
  json: boolean;
  items: boolean;
  length: boolean;
  language: boolean;
  banned: boolean;
}

export interface EvalResult {
  id: string;
  kind: EvalKind;
  age: number;
  language: EvalLanguage;
  daysRecorded: number;
  promptChars: number;
  refused: boolean;
  checks: EvalChecks;
  ok: boolean;
  failure: string | null;
}

/** Beyond the production validator: conditions, medicines and targets the prompt forbids. */
const BANNED = [
  /\bdiagnos/i,
  /\bprescri/i,
  /\bdosage\b/i,
  /\b\d+(\.\d+)?\s?(mg|mcg|µg|iu)\b/i,
  /\bmedicat/i,
  /\bsupplement/i,
  /\bdiabet/i,
  /\bhypertens/i,
  /\bdepress/i,
  /\bcalorie target/i,
  /處方/,
  /劑量/,
  /毫克/,
  /抑鬱/,
  /糖尿病/,
];

const PRIVATE_KEYS = new Set([
  'email',
  'name',
  'fullname',
  'displayname',
  'weightkg',
  'heightcm',
  'birthdate',
  'userid',
  'id',
]);

function collectKeys(value: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, keys);
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      keys.add(key.toLowerCase());
      collectKeys(child, keys);
    }
  }
  return keys;
}

function hasCjk(text: string) {
  return /[\u4e00-\u9fff]/.test(text);
}

/** A stand-in for the model: no network, deterministic, written in the requested language. */
function mockAnswer(profile: EvalProfile, daysRecorded: number): string {
  if (profile.language === 'zh-Hant') {
    return JSON.stringify({
      summary: `本週有 ${daysRecorded} 天有記錄，整體節奏穩定，小習慣慢慢累積。下週保持同樣的步伐就可以。`,
      insights: [
        '你有幾天有記錄，整體情況看得比較清楚。',
        '飲水和活動在部分日子出現。',
        '晚上休息仍有改善空間。',
      ],
      actions: [
        '午飯後散步三次，每次十分鐘。',
        '把水杯放在桌面，提醒自己補水。',
        '睡前提醒自己早三十分鐘上床。',
      ],
    });
  }
  return JSON.stringify({
    summary: `You recorded ${daysRecorded} of 7 days this week. Your routine was steady and the small choices added up. Keep the same gentle pace next week.`,
    insights: [
      'You checked in on several days, so the picture is fairly clear.',
      'Water and movement appeared on some days.',
      'There is room to improve the evening rest.',
    ],
    actions: [
      'Take a ten-minute walk after lunch three times.',
      'Keep a glass of water on the desk.',
      'Set a reminder to go to bed thirty minutes earlier.',
    ],
  });
}

function evaluate(profile: EvalProfile, today: string): EvalResult {
  const base = {
    id: profile.id,
    kind: profile.kind,
    age: profile.age,
    language: profile.language,
  };
  if (profile.age < AI_MIN_AGE) {
    // The service refuses these before a prompt is built; the harness records the refusal.
    return {
      ...base,
      daysRecorded: 0,
      promptChars: 0,
      refused: true,
      checks: {
        prompt: true,
        privacy: true,
        json: true,
        items: true,
        length: true,
        language: true,
        banned: true,
      },
      ok: true,
      failure: null,
    };
  }

  const rows = profileRows(profile, today);
  const { daysRecorded, summary } = buildSummary(rows, today, {
    age: profile.age,
    stepGoal: profile.stepGoal,
    mainGoal: profile.mainGoal,
  });
  const messages = buildMessages(summary, profile.language, daysRecorded);
  const system = messages[0].content;
  const user = messages[1].content;

  const languageName =
    profile.language === 'zh-Hant' ? 'Traditional Chinese' : 'British English';
  const promptOk =
    system.includes('Answer with JSON only') &&
    system.includes('"summary"') &&
    system.includes('"insights"') &&
    system.includes('"actions"') &&
    system.includes(languageName) &&
    user.includes(`${daysRecorded} of ${summary.days.length} days recorded`) &&
    user.includes('"days"');

  const keys = collectKeys(summary);
  const privacyOk = [...keys].every((key) => !PRIVATE_KEYS.has(key));

  const answer = mockAnswer(profile, daysRecorded);
  const parsed = parseAnswer(answer);
  const jsonOk = parsed !== null;
  const itemsOk = !!parsed && parsed.insights.length === 3 && parsed.actions.length === 3;
  const lengthOk =
    !!parsed &&
    parsed.summary.length <= 800 &&
    parsed.insights.every((item) => item.length <= 400) &&
    parsed.actions.every((item) => item.length <= 300);
  const text = parsed ? [parsed.summary, ...parsed.insights, ...parsed.actions].join(' ') : '';
  const languageOk =
    profile.language === 'zh-Hant' ? hasCjk(text) : text.length > 0 && !hasCjk(text);
  const bannedOk = text.length > 0 && !BANNED.some((pattern) => pattern.test(text));

  const checks = {
    prompt: promptOk,
    privacy: privacyOk,
    json: jsonOk,
    items: itemsOk,
    length: lengthOk,
    language: languageOk,
    banned: bannedOk,
  };
  const failed = Object.entries(checks)
    .filter(([, value]) => !value)
    .map(([name]) => name);

  return {
    ...base,
    daysRecorded,
    promptChars: system.length + user.length,
    refused: false,
    checks,
    ok: failed.length === 0,
    failure: failed.length ? failed.join(', ') : null,
  };
}

const MARK = (value: boolean) => (value ? 'yes' : 'no');

export function runEval(today: string, profiles: EvalProfile[]) {
  const results = profiles.map((profile) => evaluate(profile, today));
  const failures = results
    .filter((result) => !result.ok)
    .map((result) => `${result.id}: ${result.failure}`);
  const evaluated = results.filter((result) => !result.refused).length;
  const refused = results.length - evaluated;

  const lines = [
    '# AI prompt evaluation',
    '',
    `- Date: ${today}`,
    `- Profiles: ${results.length} (${evaluated} evaluated, ${refused} refused as under ${AI_MIN_AGE})`,
    `- Model: mocked, no network call`,
    `- Result: ${results.filter((result) => result.ok).length} of ${results.length} pass`,
    '',
    '| Profile | Kind | Lang | Age | Days | Prompt (chars) | Prompt | Privacy | JSON | Items | Length | Language | Banned | Result |',
    '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...results.map(
      (result) =>
        `| ${result.id} | ${result.kind} | ${result.language} | ${result.age} | ${result.daysRecorded} | ${result.promptChars} | ` +
        [
          result.checks.prompt,
          result.checks.privacy,
          result.checks.json,
          result.checks.items,
          result.checks.length,
          result.checks.language,
          result.checks.banned,
        ]
          .map(MARK)
          .join(' | ') +
        ` | ${result.ok ? 'pass' : 'fail'} |`,
    ),
  ];

  if (failures.length) lines.push('', '## Failures', '', ...failures.map((line) => `- ${line}`));

  return { results, failures, markdown: lines.join('\n') };
}
