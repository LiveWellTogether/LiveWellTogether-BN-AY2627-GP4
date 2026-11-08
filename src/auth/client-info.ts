import type { Platform } from './otp.js';
export function identifyClient(
  platform: Platform,
  userAgent = '',
  nativeOS?: string,
  modelName?: string,
) {
  if (platform === 'native')
    return {
      browser: null,
      operatingSystem:
        nativeOS === 'ios' ? 'iOS' : nativeOS === 'android' ? 'Android' : null,
      modelName: modelName?.trim().slice(0, 80) || null,
    };
  // Descriptive labels only; never used for trust. Do not store the raw user agent.
  const ua = userAgent.slice(0, 2048);
  const candidates: [string, RegExp][] = [
    ['Edge', /(?:Edg|EdgA|EdgiOS)\/(\d+)/],
    ['Opera', /(?:OPR|OPiOS)\/(\d+)/],
    ['Samsung Internet', /SamsungBrowser\/(\d+)/],
    ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/],
    ['Chrome', /(?:Chrome|CriOS)\/(\d+)/],
    ['Safari', /Version\/(\d+).*Safari/],
  ];
  let browser: string | null = null;
  for (const [name, pattern] of candidates) {
    const match = ua.match(pattern);
    if (match) {
      browser = name + ' ' + match[1];
      break;
    }
  }
  const operatingSystem = /iPhone|iPod/.test(ua)
    ? 'iPhone (iOS)'
    : /iPad/.test(ua)
      ? 'iPad (iPadOS)'
      : /Android/.test(ua)
        ? 'Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Macintosh|Mac OS X/.test(ua)
            ? 'macOS'
            : /CrOS/.test(ua)
              ? 'ChromeOS'
              : /Linux/.test(ua)
                ? 'Linux'
                : null;
  return { browser, operatingSystem, modelName: null };
}
