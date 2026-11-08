import { describe, expect, it } from 'vitest';
import { scrub, scrubText } from './redact.js';

describe('log scrubbing', () => {
  it('removes email addresses', () => {
    expect(scrubText('DRY RUN to alex.wong+test@example.org')).toBe(
      'DRY RUN to [email]',
    );
  });

  it('removes JWTs and bearer tokens', () => {
    // Built at runtime so the fixture never looks like a committed credential to a scanner.
    const jwt = [
      'eyJhbGciOiJIUzI1NiJ9',
      'eyJzdWIiOiIxMjM0NTY3ODkwIn0',
      'dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
    ].join('.');
    expect(scrubText(`access ${jwt}`)).toBe('access [token]');
    expect(scrubText('Authorization: Bearer abc.def-ghi')).toBe(
      'Authorization: Bearer [token]',
    );
  });

  it('removes values of secret-looking fields', () => {
    expect(scrubText('password=hunter2')).toBe('password=[redacted]');
    expect(scrubText('refreshToken: abc123')).toBe('refreshToken: [redacted]');
    expect(scrubText('otp=482913')).toBe('otp=[redacted]');
  });

  it('scrubs objects and errors without losing the message', () => {
    expect(scrub({ to: 'a@b.co', note: 'ok' })).toBe(
      '{"to":"[email]","note":"ok"}',
    );
    expect(scrub(new Error('failed for a@b.co'))).toBe(
      'Error: failed for [email]',
    );
  });
});
