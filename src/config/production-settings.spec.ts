import { describe, expect, it } from 'vitest';
import {
  assertProductionSettings,
  productionProblems,
  type EnvLike,
} from './production-settings.js';

const good: EnvLike = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://livewell:secret@db:5432/livewell',
  JWT_ACCESS_SECRET: 'a'.repeat(48),
  JWT_REFRESH_SECRET: 'b'.repeat(48),
  CORS_ORIGINS: 'https://app.example.org',
  APP_WEB_URL: 'https://app.example.org',
  SMTP_HOST: 'smtp.gmail.com',
  SMTP_PORT: '465',
  SMTP_USER: 'mailer@example.org',
  SMTP_PASSWORD: 'app-password',
  SMTP_FROM: 'mailer@example.org',
  FIREBASE_PROJECT_ID: 'project',
  FIREBASE_CLIENT_EMAIL: 'firebase@project.iam.gserviceaccount.com',
  FIREBASE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----',
};

describe('production settings gate', () => {
  it('accepts a complete environment', () => {
    expect(productionProblems(good)).toEqual([]);
    expect(() => assertProductionSettings(good)).not.toThrow();
  });

  it('does nothing outside production', () => {
    expect(() => assertProductionSettings({ NODE_ENV: 'development' })).not.toThrow();
    expect(productionProblems({ ...good, NODE_ENV: 'development' })).toEqual([]);
  });

  it('lists every missing required value at once', () => {
    const problems = productionProblems({ NODE_ENV: 'production' });
    expect(problems).toContain('DATABASE_URL is missing');
    expect(problems).toContain('CORS_ORIGINS is missing');
    expect(problems).toContain('FIREBASE_PRIVATE_KEY is missing');
    expect(problems.length).toBeGreaterThanOrEqual(13);
  });

  it('rejects short, equal or example JWT secrets', () => {
    expect(
      productionProblems({ ...good, JWT_ACCESS_SECRET: 'short' }),
    ).toContain('JWT_ACCESS_SECRET must be at least 32 characters');
    expect(
      productionProblems({ ...good, JWT_REFRESH_SECRET: good.JWT_ACCESS_SECRET }),
    ).toContain('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ');
    expect(
      productionProblems({ ...good, JWT_ACCESS_SECRET: 'change-me-change-me-change-me-change-me' }),
    ).toContain('JWT_ACCESS_SECRET still holds the example value');
  });

  it('refuses dry-run mail and demo mode in production', () => {
    const problems = productionProblems({ ...good, MAIL_DRY_RUN: 'true', DEMO_MODE: 'true' });
    expect(problems).toContain('MAIL_DRY_RUN must be off in production');
    expect(problems).toContain('DEMO_MODE must be off in production');
  });

  it('requires https for the web origin and CORS', () => {
    const problems = productionProblems({
      ...good,
      CORS_ORIGINS: 'http://localhost:8081',
      APP_WEB_URL: 'http://app.example.org',
    });
    expect(problems).toContain('CORS_ORIGINS must use https: http://localhost:8081');
    expect(problems).toContain('APP_WEB_URL must use https in production');
  });

  it('throws one error that names every problem', () => {
    expect(() =>
      assertProductionSettings({ NODE_ENV: 'production', MAIL_DRY_RUN: 'true' }),
    ).toThrow(/DATABASE_URL is missing[\s\S]*MAIL_DRY_RUN must be off/);
  });
});
