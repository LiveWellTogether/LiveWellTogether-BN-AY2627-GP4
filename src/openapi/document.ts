import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';

/** Where the generated document is kept. Committed, so every change to the API shows up in review. */
export const OPENAPI_FILE = 'docs/openapi.json';

export const OPENAPI_TITLE = 'LiveWellTogether API';

/**
 * Builds the OpenAPI 3 document from the controllers and DTOs themselves (DV-72).
 *
 * Nothing is hand-written here: paths come from the decorators, request bodies from the DTOs (the
 * `@nestjs/swagger` compiler plugin reads their TypeScript types), and `ApiBearerAuth` marks the
 * routes that need an access token.
 *
 * The document is generated as a file, not served: production is a single public server and there is
 * no staging environment to hide a Swagger page in yet. See docs/developer-guide.md.
 */
export function buildDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle(OPENAPI_TITLE)
    .setDescription(
      [
        'REST API for the LiveWellTogether app (Group 4, KV6014).',
        '',
        'Generate a current copy with `npm run openapi`; the result is `docs/openapi.json`.',
        'This document is **not** served by the API (there is no Swagger page in production).',
      ].join('\n'),
    )
    .setVersion('1.0')
    .addServer('http://localhost:3000', 'Local development')
    .addServer('https://23-141-244-185.sslip.io', 'Production (an Azure UAT server is planned)')
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Access token from POST /auth/session' },
      'access-token',
    )
    .addTag('auth', 'Sign-in, 2FA, refresh, device sessions and password reset')
    .addTag('me', 'Profile, preferences, export and account deletion')
    .addTag('health', 'Daily metrics, scores, streaks and step summaries')
    .addTag('recipes', 'Recipe catalogue')
    .addTag('groups', 'Together groups and cheers')
    .addTag('ai', 'AI health reports, consent and quota')
    .addTag('app', 'Liveness of the service itself')
    .build();
  return tidy(SwaggerModule.createDocument(app, config));
}

type Operation = {
  parameters?: Array<Record<string, unknown>>;
  responses?: Record<string, { description?: string }>;
};

const METHODS = ['get', 'put', 'post', 'delete', 'patch', 'options', 'head', 'trace'] as const;

/**
 * Two small repairs on the scanner's raw output, both about readability of the committed file:
 *
 * - A route parameter declared with `@Headers('x')` is always reported as required, so it appears
 *   twice: once from the parameter list, once from the `@ApiHeader()` that documents it properly.
 *   Keep one entry per (in, name) and prefer the documented one.
 * - The scanner leaves the success response without a description, which is legal but makes the
 *   file look unfinished. Give every response a short description.
 */
function tidy(document: OpenAPIObject): OpenAPIObject {
  for (const path of Object.values(document.paths)) {
    for (const method of METHODS) {
      const operation = (path as Record<string, unknown>)[method] as Operation | undefined;
      if (!operation) continue;

      if (operation.parameters) {
        const byName = new Map<string, Record<string, unknown>>();
        for (const parameter of operation.parameters) {
          const key = `${String(parameter.in)}:${String(parameter.name).toLowerCase()}`;
          const kept = byName.get(key);
          if (!kept || (!kept.description && parameter.description)) byName.set(key, parameter);
        }
        operation.parameters = [...byName.values()];
      }

      for (const [status, response] of Object.entries(operation.responses ?? {})) {
        if (response.description) continue;
        response.description = status.startsWith('2')
          ? 'Success. Error answers use the `{ code, message }` body described in docs/developer-guide.md.'
          : 'Error.';
      }
    }
  }
  return document;
}
