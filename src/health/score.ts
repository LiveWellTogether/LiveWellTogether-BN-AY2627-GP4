export const METRIC_RULES = {
  steps: { min: 0, max: 200000, unit: 'count', integer: true },
  activeMinutes: { min: 0, max: 1440, unit: 'min', integer: true },
  sleepHours: { min: 0, max: 24, unit: 'h', integer: false },
  waterMl: { min: 0, max: 10000, unit: 'ml', integer: true },
  breakfast: { min: 0, max: 3, unit: 'category', integer: true },
  lunch: { min: 0, max: 3, unit: 'category', integer: true },
  dinner: { min: 0, max: 3, unit: 'category', integer: true },
  mood: { min: 1, max: 5, unit: 'rating', integer: true },
  energy: { min: 1, max: 5, unit: 'rating', integer: true },
  weightKg: { min: 25, max: 300, unit: 'kg', integer: false },
  // From the phone (Health Connect), shown in the daily log only; not part of the score.
  kcalBurned: { min: 0, max: 20000, unit: 'kcal', integer: true },
  distanceM: { min: 0, max: 300000, unit: 'm', integer: false },
  restingHeartRate: { min: 20, max: 250, unit: 'bpm', integer: true },
} as const;
export type MetricType = keyof typeof METRIC_RULES;
export type MetricValues = Partial<Record<MetricType, number>>;
const clamp = (value: number) => Math.max(0, Math.min(1, value));

/** Product prototype v1, not a clinical assessment. Missing components are reweighted. */
export function calculateScore(values: MetricValues, stepGoal = 8000) {
  const activity =
    values.steps !== undefined
      ? clamp(values.steps / Math.max(1, stepGoal))
      : values.activeMinutes !== undefined
        ? clamp(values.activeMinutes / 30)
        : null;
  const hydration =
    values.waterMl === undefined ? null : clamp(values.waterMl / 2000);
  // Meal categories: skipped=0, light=1, normal=2, heavy=3. Provisional app scoring.
  const meals = [values.breakfast, values.lunch, values.dinner].filter(
    (v): v is number => v !== undefined,
  );
  const nutrition = meals.length
    ? meals.reduce((sum, v) => sum + [0, 0.75, 1, 0.5][v], 0) / meals.length
    : null;
  const rest = [
    values.sleepHours === undefined ? null : clamp(values.sleepHours / 8),
    values.mood === undefined ? null : clamp((values.mood - 1) / 4),
  ].filter((v): v is number => v !== null);
  const sleepMood = rest.length
    ? rest.reduce((sum, v) => sum + v, 0) / rest.length
    : null;
  const raw = [
    { id: 'activity', weight: 40, ratio: activity },
    { id: 'hydration', weight: 20, ratio: hydration },
    { id: 'nutrition', weight: 20, ratio: nutrition },
    { id: 'sleepMood', weight: 20, ratio: sleepMood },
  ];
  const availableWeight = raw.reduce(
    (sum, part) => sum + (part.ratio === null ? 0 : part.weight),
    0,
  );
  const parts = raw.map((part) => ({
    ...part,
    effectiveWeight:
      part.ratio === null ? 0 : (part.weight / availableWeight) * 100,
    contribution:
      part.ratio === null
        ? 0
        : ((part.ratio * part.weight) / availableWeight) * 100,
  }));
  return {
    value: availableWeight
      ? Math.round(parts.reduce((sum, p) => sum + p.contribution, 0))
      : null,
    version: 'prototype-v1',
    availableWeight,
    parts,
  };
}
