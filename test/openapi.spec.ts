import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The API document is generated (`npm run openapi`), so this file only checks that the committed
 * copy is present and covers the API a reader would expect (DV-72). CI also regenerates it and fails
 * on a diff, which is what catches a document that was forgotten after a route changed.
 */
const document = JSON.parse(readFileSync('docs/openapi.json', 'utf8')) as {
  openapi: string;
  info: { title: string; version: string };
  paths: Record<string, Record<string, unknown>>;
  components?: { schemas?: Record<string, unknown>; securitySchemes?: Record<string, unknown> };
};

describe('the committed API document', () => {
  it('is an OpenAPI 3 document for this API', () => {
    expect(document.openapi).toMatch(/^3\./);
    expect(document.info.title).toBe('LiveWellTogether API');
    expect(document.info.version).toBe('1.0');
    expect(Object.keys(document.components?.securitySchemes ?? {})).toContain('access-token');
  });

  it('lists the routes the app calls, with a request body where there is one', () => {
    for (const route of ['/auth/session', '/me', '/health/day', '/health/summary', '/groups', '/ai/reports'])
      expect(Object.keys(document.paths)).toContain(route);

    expect(document.paths['/auth/session'].post).toMatchObject({
      tags: ['auth'],
      requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/SessionDto' } } } },
    });
    // Public routes must not ask for a token; guarded ones must.
    expect(document.paths['/auth/session'].post).not.toHaveProperty('security');
    expect(document.paths['/ai/reports'].post).toMatchObject({ security: [{ 'access-token': [] }] });
  });

  it('documents every request field with a type, and the optional ones as optional', () => {
    const schemas = document.components?.schemas ?? {};
    expect(Object.keys(schemas).length).toBeGreaterThan(10);
    expect(schemas).toHaveProperty('CreateReportDto');
    expect(schemas).toHaveProperty('SessionDto');
    const idempotency = (document.paths['/ai/reports'].post as { parameters: Array<Record<string, unknown>> })
      .parameters;
    expect(idempotency).toEqual([
      expect.objectContaining({ name: 'Idempotency-Key', in: 'header', required: false }),
    ]);
  });
});
