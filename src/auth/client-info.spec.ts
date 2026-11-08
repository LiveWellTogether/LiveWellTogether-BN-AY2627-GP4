import { describe, expect, it } from 'vitest';
import { identifyClient } from './client-info.js';
describe('device display labels', () => {
  it.each([
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0',
      'Edge 141',
      'Windows',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0) Chrome/141.0.0.0 Safari/537.36',
      'Chrome 141',
      'Windows',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.0 Safari/605.1',
      'Safari 18',
      'macOS',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Version/18.0 Mobile/15E148 Safari/604.1',
      'Safari 18',
      'iPhone (iOS)',
    ],
    [
      'Mozilla/5.0 (iPhone) CriOS/141.0.0.0 Mobile/15E148 Safari/604.1',
      'Chrome 141',
      'iPhone (iOS)',
    ],
    [
      'Mozilla/5.0 (Android 15) Chrome/141.0.0.0 Safari/537.36 SamsungBrowser/29.0',
      'Samsung Internet 29',
      'Android',
    ],
    ['Mozilla/5.0 (X11; Linux x86_64) Firefox/144.0', 'Firefox 144', 'Linux'],
  ])(
    'recognises %s without confusing browser compatibility tokens',
    (ua, browser, os) => {
      expect(identifyClient('web', ua)).toEqual({
        browser,
        operatingSystem: os,
        modelName: null,
      });
    },
  );
  it('does not invent a browser for unknown clients or persist raw user-agent strings', () => {
    expect(identifyClient('web', 'unknown')).toEqual({
      browser: null,
      operatingSystem: null,
      modelName: null,
    });
  });
  it('uses native model and OS without treating the app as Safari', () => {
    expect(identifyClient('native', 'Safari/1', 'ios', 'iPhone 16')).toEqual({
      browser: null,
      operatingSystem: 'iOS',
      modelName: 'iPhone 16',
    });
  });
});
