import { describe, expect, it } from 'vitest';
import { demoConfig, isDemoEmail } from './demo-config.js';

describe('demo mode', () => {
  it('is off unless DEMO_MODE=true', () => {
    expect(demoConfig({}).enabled).toBe(false);
    expect(demoConfig({ DEMO_MODE: '1' }).enabled).toBe(false);
    expect(demoConfig({ DEMO_MODE: 'true' }).enabled).toBe(true);
  });
  it('refuses to run on a production server', () => {
    expect(() => demoConfig({ DEMO_MODE: 'true', NODE_ENV: 'production' })).toThrow();
    expect(demoConfig({ NODE_ENV: 'production' }).enabled).toBe(false);
  });
  it('only matches the demo email, and only when on', () => {
    const on = demoConfig({ DEMO_MODE: 'true' });
    expect(isDemoEmail('Demo@Example.com ', on)).toBe(true);
    expect(isDemoEmail('someone@example.com', on)).toBe(false);
    expect(isDemoEmail('demo@example.com', demoConfig({}))).toBe(false);
    expect(isDemoEmail('alex@test.org', demoConfig({ DEMO_MODE: 'true', DEMO_EMAIL: 'alex@test.org' }))).toBe(true);
  });
});
