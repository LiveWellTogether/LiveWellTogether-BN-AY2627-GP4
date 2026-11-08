/**
 * Production settings gate (DV-05).
 * Secrets come from the host environment, never from a committed file, so the API refuses to
 * start in production when a critical value is missing or still looks like an example.
 */
export type EnvLike = Record<string, string | undefined>;

const REQUIRED = [
  'DATABASE_URL',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'CORS_ORIGINS',
  'APP_WEB_URL',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASSWORD',
  'SMTP_FROM',
  'FIREBASE_PROJECT_ID',
  'FIREBASE_CLIENT_EMAIL',
  'FIREBASE_PRIVATE_KEY',
];

const EXAMPLE_VALUE = /change[-_ ]?me|example|replace[-_ ]?me/i;
const MIN_SECRET_LENGTH = 32;

export function productionProblems(env: EnvLike): string[] {
  const problems: string[] = [];
  for (const key of REQUIRED)
    if (!env[key]?.trim()) problems.push(`${key} is missing`);

  for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
    const value = env[key]?.trim() ?? '';
    if (!value) continue;
    if (value.length < MIN_SECRET_LENGTH)
      problems.push(`${key} must be at least ${MIN_SECRET_LENGTH} characters`);
    if (EXAMPLE_VALUE.test(value))
      problems.push(`${key} still holds the example value`);
  }
  if (
    env.JWT_ACCESS_SECRET &&
    env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET
  )
    problems.push('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ');

  if (env.MAIL_DRY_RUN === 'true')
    problems.push('MAIL_DRY_RUN must be off in production');
  if (env.DEMO_MODE === 'true')
    problems.push('DEMO_MODE must be off in production');

  const origins = (env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  for (const origin of origins)
    if (!origin.startsWith('https://'))
      problems.push(`CORS_ORIGINS must use https: ${origin}`);

  if (env.APP_WEB_URL && !env.APP_WEB_URL.startsWith('https://'))
    problems.push('APP_WEB_URL must use https in production');

  return problems;
}

/** Throws with every problem at once, so one deploy fixes the whole list. */
export function assertProductionSettings(env: EnvLike): void {
  if (env.NODE_ENV !== 'production') return;
  const problems = productionProblems(env);
  if (problems.length)
    throw new Error(
      'Production settings are incomplete:\n- ' + problems.join('\n- '),
    );
}
