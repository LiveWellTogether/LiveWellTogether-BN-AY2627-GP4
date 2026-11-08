import { HttpException, HttpStatus } from '@nestjs/common';

/** Auth errors carry a stable code and a message in the caller's language (DV-13). */
export type AuthLanguage = 'en' | 'zh-Hant';

export type AuthErrorCode =
  | 'session_expired'
  | 'invalid_sign_in'
  | 'account_disabled'
  | 'email_missing'
  | 'email_not_verified'
  | 'code_invalid'
  | 'sign_in_unavailable';

const MESSAGES: Record<AuthErrorCode, Record<AuthLanguage, string>> = {
  session_expired: {
    en: 'Your sign-in has expired. Please sign in again.',
    'zh-Hant': '登入已逾時，請重新登入。',
  },
  invalid_sign_in: {
    en: 'Sign-in failed. Please try again.',
    'zh-Hant': '登入失敗，請再試一次。',
  },
  account_disabled: {
    en: 'This account is disabled. Please contact us.',
    'zh-Hant': '這個帳戶已被停用，請聯絡我們。',
  },
  email_missing: {
    en: 'This account has no email address. Please use another sign-in method.',
    'zh-Hant': '這個帳戶沒有電郵地址，請改用其他登入方法。',
  },
  email_not_verified: {
    en: 'This email is not verified yet. Verify it first, or sign in the way you did before.',
    'zh-Hant': '此電郵尚未驗證。請先驗證電郵，或改用你原本的登入方法。',
  },
  code_invalid: {
    en: 'The code is wrong or has expired.',
    'zh-Hant': '驗證碼不正確或已逾時。',
  },
  sign_in_unavailable: {
    en: 'Sign-in is unavailable right now. Please try again shortly.',
    'zh-Hant': '登入服務暫時未能使用，請稍後再試。',
  },
};

const STATUS: Record<AuthErrorCode, HttpStatus> = {
  session_expired: HttpStatus.UNAUTHORIZED,
  invalid_sign_in: HttpStatus.UNAUTHORIZED,
  account_disabled: HttpStatus.FORBIDDEN,
  email_missing: HttpStatus.UNAUTHORIZED,
  email_not_verified: HttpStatus.CONFLICT,
  code_invalid: HttpStatus.BAD_REQUEST,
  sign_in_unavailable: HttpStatus.SERVICE_UNAVAILABLE,
};

/** `zh-Hant`, `zh-TW`, `zh-HK`, `zh` all get Traditional Chinese; anything else gets English. */
export function authLanguage(header?: string | string[]): AuthLanguage {
  const value = Array.isArray(header) ? header[0] : header;
  return /^\s*zh(-|_)?(hant|tw|hk)?\b/i.test(value ?? '') ? 'zh-Hant' : 'en';
}

export function authMessage(code: AuthErrorCode, language: AuthLanguage): string {
  return MESSAGES[code][language];
}

export function authError(
  code: AuthErrorCode,
  language: AuthLanguage = 'en',
): HttpException {
  return new HttpException(
    { code, message: authMessage(code, language) },
    STATUS[code],
  );
}

/** Firebase Admin error code -> our stable code. */
export function firebaseErrorCode(error: unknown): AuthErrorCode {
  const code = (error as { code?: string })?.code ?? '';
  if (
    code === 'auth/id-token-expired' ||
    code === 'auth/id-token-revoked' ||
    code === 'auth/session-cookie-expired'
  )
    return 'session_expired';
  if (code === 'auth/user-disabled') return 'account_disabled';
  if (
    code === 'auth/invalid-id-token' ||
    code === 'auth/argument-error' ||
    code === 'auth/user-not-found' ||
    code === 'auth/invalid-credential'
  )
    return 'invalid_sign_in';
  return 'sign_in_unavailable';
}
