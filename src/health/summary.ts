/** Length of the two summary ranges, in days, counting today. */
export const SUMMARY_DAYS = { week: 7, month: 30 } as const;
export type SummaryRange = keyof typeof SUMMARY_DAYS;

export interface SummaryPoint {
  date: string;
  steps: number | null;
}

/** First and last calendar day of the range, ending today, as YYYY-MM-DD. */
export function summaryWindow(range: SummaryRange, today: string) {
  const days = SUMMARY_DAYS[range];
  const end = new Date(`${today}T00:00:00.000Z`);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  return { days, from: start.toISOString().slice(0, 10), to: today };
}

/**
 * Weekly or monthly step summary for one account.
 * The daily average divides by the length of the range, so a quiet week is not
 * flattered by the days without a record; `daysRecorded` says how many days have data.
 */
export function summarise(
  range: SummaryRange,
  today: string,
  stepsByDate: ReadonlyMap<string, number>,
) {
  const { days, from, to } = summaryWindow(range, today);
  const series: SummaryPoint[] = [];
  for (let offset = 0; offset < days; offset++) {
    const date = new Date(`${from}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    const key = date.toISOString().slice(0, 10);
    series.push({ date: key, steps: stepsByDate.get(key) ?? null });
  }
  const recorded = series.filter(
    (point): point is { date: string; steps: number } => point.steps !== null,
  );
  const totalSteps = recorded.reduce((sum, point) => sum + point.steps, 0);
  const bestDay =
    recorded.length === 0
      ? null
      : recorded.reduce((best, point) =>
          point.steps > best.steps ? point : best,
        );
  return {
    range,
    from,
    to,
    days,
    daysRecorded: recorded.length,
    totalSteps,
    dailyAverage: Math.round(totalSteps / days),
    bestDay,
    series,
  };
}
