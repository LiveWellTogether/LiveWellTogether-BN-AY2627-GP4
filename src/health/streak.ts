/** Awards for check-in streaks, in days. The app shows the next one as a target. */
export const STREAK_AWARDS = [3, 7, 14, 30, 60, 100] as const;

/** Today's date (YYYY-MM-DD) in the user's time zone. */
export function todayIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function previousDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Check-in streak from the days that have any record.
 * A streak still counts when today has no record yet but yesterday has, so it does not
 * reset in the morning before the user checks in.
 */
export function streakFrom(recordedDates: Iterable<string>, today: string) {
  const days = new Set(recordedDates);
  const checkedInToday = days.has(today);
  let cursor = checkedInToday ? today : previousDay(today);
  let current = 0;
  while (days.has(cursor)) {
    current++;
    cursor = previousDay(cursor);
  }
  const earned = STREAK_AWARDS.filter((award) => current >= award);
  const next = STREAK_AWARDS.find((award) => award > current) ?? null;
  return {
    current,
    checkedInToday,
    awards: earned,
    nextAward: next,
  };
}
