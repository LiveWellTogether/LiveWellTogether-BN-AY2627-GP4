/**
 * Demo mode, for demos and testing on a developer's own computer only.
 * DEMO_MODE=true fills the demo account with example data on start and hands the demo
 * account's 2FA code to the app, so nobody needs the (non-existent) demo mailbox.
 * It is refused when NODE_ENV=production, so it can never weaken 2FA on a real server.
 */
export const DEFAULT_DEMO_EMAIL = 'demo@example.com';

export type DemoConfig = { enabled: boolean; email: string };

export function demoConfig(env: NodeJS.ProcessEnv = process.env): DemoConfig {
  const wanted = env.DEMO_MODE === 'true';
  if (wanted && env.NODE_ENV === 'production')
    throw new Error('DEMO_MODE must not be used with NODE_ENV=production');
  return {
    enabled: wanted,
    email: (env.DEMO_EMAIL ?? DEFAULT_DEMO_EMAIL).trim().toLowerCase(),
  };
}

export function isDemoEmail(email: string, config: DemoConfig = demoConfig()): boolean {
  return config.enabled && email.trim().toLowerCase() === config.email;
}
