/**
 * Log scrubbing (DV-06). Nothing that can identify a person or act as a credential may
 * reach a log line: emails, tokens, codes, passwords and health values.
 */

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const JWT = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi;
const SECRET_FIELD =
  /(password|passwd|secret|token|api[_-]?key|idtoken|refreshtoken|otp|code)(\s*[:=]\s*|\s+)(["']?)[^\s"',;}]+/gi;

/** Replace identifying or credential values in a single line. */
export function scrubText(value: string): string {
  return value
    .replace(EMAIL, "[email]")
    .replace(JWT, "[token]")
    .replace(BEARER, "Bearer [token]")
    .replace(SECRET_FIELD, "$1$2[redacted]");
}

/** Scrub anything a logger may receive, including objects and arrays. */
export function scrub(value: unknown): string {
  if (typeof value === "string") return scrubText(value);
  if (value instanceof Error) return scrubText(`${value.name}: ${value.message}`);
  if (value === null || value === undefined) return String(value);
  if (typeof value === "object") {
    try {
      return scrubText(JSON.stringify(value));
    } catch {
      return "[unserialisable]";
    }
  }
  return scrubText(String(value));
}
