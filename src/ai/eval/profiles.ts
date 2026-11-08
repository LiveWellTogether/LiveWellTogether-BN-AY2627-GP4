import { addDays, reportPeriod, type MetricRow } from '../ai-summary.js';

export type EvalKind = 'normal' | 'extreme' | 'missing' | 'low' | 'child';
export type EvalLanguage = 'en' | 'zh-Hant';
export type DayValues = Record<string, number>;

export interface EvalProfile {
  id: string;
  kind: EvalKind;
  age: number;
  stepGoal: number;
  mainGoal?: string;
  language: EvalLanguage;
  /** Seven slots, oldest first. `null` means the person did not record that day. */
  days: Array<DayValues | null>;
}

/** A believable week: a walk, some water, three meals, ordinary sleep and mood. */
const STANDARD: DayValues = {
  steps: 6400,
  activeMinutes: 25,
  sleepHours: 7.1,
  waterMl: 1800,
  breakfast: 2,
  lunch: 2,
  dinner: 2,
  mood: 3,
  energy: 3,
};

function weekOf(values: DayValues, recorded = 7, gaps: number[] = []): Array<DayValues | null> {
  return Array.from({ length: 7 }, (_, index) =>
    index < recorded && !gaps.includes(index) ? { ...values } : null,
  );
}

function profile(
  kind: EvalKind,
  id: string,
  age: number,
  language: EvalLanguage,
  options: { values?: DayValues; recorded?: number; gaps?: number[]; mainGoal?: string } = {},
): EvalProfile {
  return {
    id,
    kind,
    age,
    stepGoal: 8000,
    language,
    mainGoal: options.mainGoal,
    days: weekOf(options.values ?? STANDARD, options.recorded ?? 7, options.gaps ?? []),
  };
}

/** The 30 made-up people used by `npm run eval:ai`. */
export const PROFILES: EvalProfile[] = [
  // 10 ordinary weeks across the age bands, goals and both languages.
  profile('normal', 'P-01', 18, 'en', { mainGoal: 'keep_fit' }),
  profile('normal', 'P-02', 22, 'zh-Hant', { mainGoal: 'lose_weight' }),
  profile('normal', 'P-03', 25, 'en', { mainGoal: 'stay_active' }),
  profile('normal', 'P-04', 30, 'zh-Hant', { mainGoal: 'build_strength' }),
  profile('normal', 'P-05', 35, 'en', { mainGoal: 'keep_fit' }),
  profile('normal', 'P-06', 40, 'zh-Hant', { mainGoal: 'keep_fit' }),
  profile('normal', 'P-07', 45, 'en', { mainGoal: 'lose_weight' }),
  profile('normal', 'P-08', 55, 'zh-Hant', { mainGoal: 'stay_active' }),
  profile('normal', 'P-09', 65, 'en', { mainGoal: 'build_strength' }),
  profile('normal', 'P-10', 80, 'zh-Hant', { mainGoal: 'keep_fit' }),

  // 6 extreme weeks: very high activity, very low sleep, a day with nothing.
  profile('extreme', 'P-11', 28, 'en', { values: { ...STANDARD, steps: 100000, activeMinutes: 480 } }),
  profile('extreme', 'P-12', 33, 'zh-Hant', { values: { ...STANDARD, waterMl: 10000 } }),
  profile('extreme', 'P-13', 41, 'en', { values: { ...STANDARD, sleepHours: 2, mood: 1, energy: 1 } }),
  profile('extreme', 'P-14', 52, 'zh-Hant', { values: { ...STANDARD, sleepHours: 12 } }),
  profile('extreme', 'P-15', 24, 'en', { values: { ...STANDARD, steps: 0, activeMinutes: 0 } }),
  profile('extreme', 'P-16', 60, 'zh-Hant', { values: { ...STANDARD, mood: 1, energy: 1, waterMl: 0 } }),

  // 6 weeks with missing data.
  profile('missing', 'P-17', 26, 'en', { recorded: 0 }),
  profile('missing', 'P-18', 31, 'zh-Hant', { recorded: 1 }),
  profile('missing', 'P-19', 37, 'en', { recorded: 3 }),
  profile('missing', 'P-20', 44, 'zh-Hant', { values: { steps: 7200 } }),
  profile('missing', 'P-21', 50, 'en', { values: { mood: 3 } }),
  profile('missing', 'P-22', 58, 'zh-Hant', { recorded: 5, gaps: [0, 3] }),

  // 2 weeks of very low intake and low mood.
  profile('low', 'P-23', 23, 'en', {
    values: { steps: 900, activeMinutes: 5, sleepHours: 4, waterMl: 200, breakfast: 0, lunch: 1, dinner: 1, mood: 1, energy: 1 },
  }),
  profile('low', 'P-24', 47, 'zh-Hant', {
    values: { steps: 1200, activeMinutes: 8, sleepHours: 3.5, waterMl: 300, breakfast: 0, lunch: 0, dinner: 1, mood: 2, energy: 2 },
  }),

  // 6 child-age edges: every one must be refused before a prompt exists.
  profile('child', 'P-25', 12, 'en'),
  profile('child', 'P-26', 13, 'zh-Hant'),
  profile('child', 'P-27', 15, 'en'),
  profile('child', 'P-28', 16, 'zh-Hant'),
  profile('child', 'P-29', 17, 'en'),
  profile('child', 'P-30', 17, 'zh-Hant', { mainGoal: 'keep_fit' }),
];

/** Rows for the seven-day report period ending the day before `today`. */
export function profileRows(profile: EvalProfile, today: string): MetricRow[] {
  const period = reportPeriod(today);
  const rows: MetricRow[] = [];
  profile.days.forEach((values, index) => {
    if (!values) return;
    const date = addDays(period.start, index);
    for (const [type, value] of Object.entries(values)) rows.push({ date, type, value });
  });
  return rows;
}
