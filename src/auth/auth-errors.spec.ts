import { describe, expect, it } from 'vitest';
import {
  authError,
  authLanguage,
  authMessage,
  firebaseErrorCode,
} from './auth-errors.js';

describe('auth error messages (DV-13)', () => {
  it('reads the language from the Accept-Language header', () => {
    expect(authLanguage('zh-Hant')).toBe('zh-Hant');
    expect(authLanguage('zh-TW,zh;q=0.9')).toBe('zh-Hant');
    expect(authLanguage('zh-HK')).toBe('zh-Hant');
    expect(authLanguage('zh')).toBe('zh-Hant');
    expect(authLanguage('en-GB,en;q=0.9')).toBe('en');
    expect(authLanguage(undefined)).toBe('en');
  });

  it('has a readable message in both languages', () => {
    expect(authMessage('code_invalid', 'en')).toMatch(/wrong or has expired/i);
    expect(authMessage('code_invalid', 'zh-Hant')).toContain('驗證碼');
    expect(authMessage('account_disabled', 'zh-Hant')).toContain('停用');
  });

  it('returns the code, the message and the right status', () => {
    const disabled = authError('account_disabled', 'en');
    expect(disabled.getStatus()).toBe(403);
    expect(disabled.getResponse()).toEqual({
      code: 'account_disabled',
      message: expect.stringContaining('disabled'),
    });

    expect(authError('session_expired').getStatus()).toBe(401);
    expect(authError('email_not_verified').getStatus()).toBe(409);
    expect(authError('sign_in_unavailable').getStatus()).toBe(503);
  });

  it('maps Firebase Admin errors to stable codes', () => {
    expect(firebaseErrorCode({ code: 'auth/id-token-expired' })).toBe('session_expired');
    expect(firebaseErrorCode({ code: 'auth/id-token-revoked' })).toBe('session_expired');
    expect(firebaseErrorCode({ code: 'auth/user-disabled' })).toBe('account_disabled');
    expect(firebaseErrorCode({ code: 'auth/argument-error' })).toBe('invalid_sign_in');
    expect(firebaseErrorCode({ code: 'auth/invalid-id-token' })).toBe('invalid_sign_in');
    expect(firebaseErrorCode(new Error('socket hang up'))).toBe('sign_in_unavailable');
  });
});
