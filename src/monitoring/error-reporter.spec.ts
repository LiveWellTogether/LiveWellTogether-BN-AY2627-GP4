import { describe, expect, it, vi } from 'vitest';
import {
  createErrorReporter,
  LogErrorReporter,
  parseSentryDsn,
  SentryErrorReporter,
} from './error-reporter.js';

const DSN = 'https://public-key@o4507.ingest.sentry.io/4507000000000000';

describe('error reporter', () => {
  it('parses the parts of a Sentry DSN', () => {
    expect(parseSentryDsn(DSN)).toEqual({
      publicKey: 'public-key',
      projectId: '4507000000000000',
      origin: 'https://o4507.ingest.sentry.io',
    });
    expect(parseSentryDsn('not a dsn')).toBeNull();
    expect(parseSentryDsn('https://example.com')).toBeNull();
  });

  it('falls back to structured logs without a DSN', () => {
    expect(createErrorReporter({})).toBeInstanceOf(LogErrorReporter);
    expect(createErrorReporter({ SENTRY_DSN: 'broken' })).toBeInstanceOf(LogErrorReporter);
    expect(createErrorReporter({ SENTRY_DSN: DSN })).toBeInstanceOf(SentryErrorReporter);
  });

  it('posts a scrubbed event to the store endpoint', async () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 200 }));
    const reporter = new SentryErrorReporter(DSN, fetcher as unknown as typeof fetch);

    reporter.report(new Error('failed for alex@example.org'), {
      method: 'POST',
      path: '/auth/session',
      status: 500,
    });

    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://o4507.ingest.sentry.io/api/4507000000000000/store/');
    expect((init.headers as Record<string, string>)['X-Sentry-Auth']).toContain(
      'sentry_key=public-key',
    );
    const event = JSON.parse(String(init.body));
    expect(event.level).toBe('error');
    expect(event.exception.values[0].value).toBe('failed for [email]');
    expect(event.extra).toEqual({
      method: 'POST',
      path: '/auth/session',
      status: 500,
      requestId: undefined,
    });
  });

  it('stops after the per-minute limit', () => {
    const fetcher = vi.fn(async () => new Response(null, { status: 200 }));
    const reporter = new SentryErrorReporter(DSN, fetcher as unknown as typeof fetch, 2);

    for (let i = 0; i < 5; i++)
      reporter.report(new Error('boom'), { method: 'GET', path: '/', status: 500 });

    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('never throws when Sentry is unreachable', () => {
    const fetcher = vi.fn(async () => {
      throw new Error('network down');
    });
    const reporter = new SentryErrorReporter(DSN, fetcher as unknown as typeof fetch);
    expect(() =>
      reporter.report(new Error('boom'), { method: 'GET', path: '/', status: 500 }),
    ).not.toThrow();
  });
});

describe('log reporter', () => {
  it('writes one JSON line without personal data', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    new LogErrorReporter().report(new Error('failed for alex@example.org'), {
      method: 'POST',
      path: '/auth/session',
      status: 500,
    });
    const line = String(spy.mock.calls[0][0]);
    spy.mockRestore();
    expect(JSON.parse(line)).toMatchObject({ level: 'error', path: '/auth/session' });
    expect(line).not.toContain('alex@example.org');
  });
});
