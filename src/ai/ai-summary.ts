import { REPORT_DAYS } from './ai.constants.js';

/**
 * Builds the small summary that is the only data sent to the AI (SEC-02 data minimisation).
 * No name, email, photo, exact date of birth, height, weight or ids: only daily numbers,
 * the weekday, an age band, the step goal and the main goal.
 */
export type MetricRow = { date: string; type: string; value: number };

const DAILY_TYPES = [
  'steps',
  'activeMinutes',
  'sleepHours',
  'waterMl',
  'breakfast',
  'lunch',
  'dinner',
  'mood',
  'energy',
] as const;
const AVERAGE_TYPES = ['steps', 'activeMinutes', 'sleepHours', 'waterMl', 'mood', 'energy'] as const;
const MEAL_TYPES = new Set(['breakfast', 'lunch', 'dinner']);
const MEAL_WORDS = ['skipped', 'light', 'normal', 'heavy'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MAIN_GOALS = new Set(['lose_weight', 'keep_fit', 'build_strength', 'stay_active']);

export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The 7 days before today, and the 7 days before those (for the comparison). */
export function reportPeriod(today: string) {
  return {
    start: addDays(today, -REPORT_DAYS),
    end: addDays(today, -1),
    previousStart: addDays(today, -2 * REPORT_DAYS),
    previousEnd: addDays(today, -REPORT_DAYS - 1),
  };
}

export function ageBand(age: number): string {
  const bands: [number, string][] = [
    [25, '18-24'],
    [35, '25-34'],
    [45, '35-44'],
    [55, '45-54'],
    [65, '55-64'],
    [75, '65-74'],
  ];
  return bands.find(([limit]) => age < limit)?.[1] ?? '75+';
}

function valuesByDay(rows: MetricRow[]) {
  const days = new Map<string, Record<string, number>>();
  for (const row of rows) {
    if (!(DAILY_TYPES as readonly string[]).includes(row.type)) continue;
    const values = days.get(row.date) ?? {};
    values[row.type] = row.value;
    days.set(row.date, values);
  }
  return days;
}

export function buildSummary(
  rows: MetricRow[],
  today: string,
  profile: { age: number; stepGoal: number; mainGoal?: string | null },
) {
  const period = reportPeriod(today);
  const byDay = valuesByDay(rows);

  const days = Array.from({ length: REPORT_DAYS }, (_, i) => {
    const date = addDays(period.start, i);
    const values = byDay.get(date);
    const day: Record<string, string | number | boolean> = {
      weekday: WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()],
      recorded: !!values,
    };
    for (const [type, value] of Object.entries(values ?? {}))
      day[type] = MEAL_TYPES.has(type) ? (MEAL_WORDS[value] ?? 'normal') : value;
    return day;
  });
  const daysRecorded = days.filter((day) => day.recorded).length;

  const previous = Array.from({ length: REPORT_DAYS }, (_, i) =>
    byDay.get(addDays(period.previousStart, i)),
  ).filter((values) => values !== undefined);
  const previousWeekAverage = previous.length
    ? Object.fromEntries(
        AVERAGE_TYPES.flatMap((type) => {
          const list = previous.map((values) => values[type]).filter((v) => v !== undefined);
          if (!list.length) return [];
          const average = list.reduce((sum, v) => sum + v, 0) / list.length;
          return [[type, Math.round(average * 10) / 10]];
        }),
      )
    : null;

  return {
    daysRecorded,
    periodStart: period.start,
    periodEnd: period.end,
    summary: {
      ageBand: ageBand(profile.age),
      stepGoal: profile.stepGoal,
      ...(profile.mainGoal && MAIN_GOALS.has(profile.mainGoal) ? { mainGoal: profile.mainGoal } : {}),
      days,
      previousWeekAverage: previousWeekAverage && {
        daysRecorded: previous.length,
        ...previousWeekAverage,
      },
    },
  };
}

export type AiSummary = ReturnType<typeof buildSummary>['summary'];
