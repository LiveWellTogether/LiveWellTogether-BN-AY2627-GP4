/** Version of the AI consent text. Change it when the text changes: everyone must agree again (SEC-02). */
export const AI_CONSENT_VERSION = '2026-10-19';

/** Free AI health reports per user per calendar month (user time zone). The demo account has no limit. */
export const MONTHLY_REPORTS = 5;

/** Days in one report. The day the report is made is not counted, because it is not over yet. */
export const REPORT_DAYS = 7;

export const AI_LANGUAGES = ['en', 'zh-Hant'] as const;
export type AiLanguage = (typeof AI_LANGUAGES)[number];
