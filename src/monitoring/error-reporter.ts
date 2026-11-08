import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { scrub } from './redact.js';

export interface ErrorContext {
  method: string;
  path: string;
  status: number;
  requestId?: string;
}

/** Where a server error goes (DV-06). One implementation logs, one sends to Sentry. */
export abstract class ErrorReporter {
  abstract report(error: Error, context: ErrorContext): void;
}

/** Always available: one structured JSON line per server error, already scrubbed. */
export class LogErrorReporter extends ErrorReporter {
  report(error: Error, context: ErrorContext): void {
    console.error(
      JSON.stringify({
        level: 'error',
        event: 'request_failed',
        at: new Date().toISOString(),
        ...context,
        error: scrub(error),
        stack: scrub(error.stack ?? ''),
      }),
    );
  }
}

export interface SentryDsn {
  publicKey: string;
  projectId: string;
  origin: string;
}

/** `https://<key>@o123.ingest.sentry.io/<project>` -> its three useful parts. */
export function parseSentryDsn(dsn: string): SentryDsn | null {
  try {
    const url = new URL(dsn);
    const projectId = url.pathname.replace(/^\//, '');
    if (!url.username || !projectId) return null;
    return { publicKey: url.username, projectId, origin: url.origin };
  } catch {
    return null;
  }
}

/**
 * Sends the event to Sentry's store endpoint without the SDK.
 * Only used when SENTRY_DSN is set; a missing or malformed DSN falls back to logs.
 */
export class SentryErrorReporter extends ErrorReporter {
  private readonly dsn: SentryDsn | null;
  private windowStarted = 0;
  private sentInWindow = 0;

  constructor(
    dsn: string,
    private readonly fetcher: typeof fetch = fetch,
    private readonly perMinute = 20,
  ) {
    super();
    this.dsn = parseSentryDsn(dsn);
  }

  report(error: Error, context: ErrorContext): void {
    if (!this.dsn) return;
    if (!this.allow()) return;

    const event = {
      event_id: randomUUID().replace(/-/g, ''),
      timestamp: new Date().toISOString(),
      platform: 'node',
      level: 'error',
      logger: 'livewell-api',
      environment: process.env.NODE_ENV ?? 'development',
      release: process.env.RELEASE ?? undefined,
      server_name: process.env.HOSTNAME ?? hostname(),
      message: { formatted: scrub(error.message) },
      exception: {
        values: [{ type: error.name, value: scrub(error.message) }],
      },
      extra: {
        method: context.method,
        path: context.path,
        status: context.status,
        requestId: context.requestId,
      },
      tags: { service: 'livewell-api' },
    };

    void this.fetcher(`${this.dsn.origin}/api/${this.dsn.projectId}/store/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${this.dsn.publicKey}, sentry_client=livewell-api/1.0`,
      },
      body: JSON.stringify(event),
    }).catch(() => undefined);
  }

  /** A broken service must not hammer Sentry with one request per error. */
  private allow(): boolean {
    const now = Date.now();
    if (now - this.windowStarted > 60_000) {
      this.windowStarted = now;
      this.sentInWindow = 0;
    }
    if (this.sentInWindow >= this.perMinute) return false;
    this.sentInWindow += 1;
    return true;
  }
}

export function createErrorReporter(env: NodeJS.ProcessEnv = process.env): ErrorReporter {
  const dsn = env.SENTRY_DSN?.trim();
  if (dsn && parseSentryDsn(dsn)) return new SentryErrorReporter(dsn);
  return new LogErrorReporter();
}

