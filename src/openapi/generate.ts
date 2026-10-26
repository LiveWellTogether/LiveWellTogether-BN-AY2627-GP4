import { writeFileSync } from 'node:fs';
import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module.js';
import { buildDocument, OPENAPI_FILE } from './document.js';

/**
 * Writes docs/openapi.json from the controllers and DTOs (DV-72). Run `npm run openapi`.
 *
 * It runs from `dist` on purpose: the `@nestjs/swagger` compiler plugin adds the field metadata to
 * the DTOs while TypeScript compiles them, so the document is only complete after a build. It uses
 * `@nestjs/testing` to read the metadata without booting the real application, so it is a
 * development tool: run it on your machine, not on the server.
 *
 * The testing module reads metadata only. It never calls `init()`, so nothing connects to the
 * database, Firebase or the mail server: this works on a laptop with no services running.
 */
const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
const app = moduleRef.createNestApplication();
const document = buildDocument(app);
await app.close();

const paths = Object.keys(document.paths);
const schemas = Object.keys(document.components?.schemas ?? {});
if (paths.length < 20) {
  throw new Error(`Only ${paths.length} paths in the document: is the app wired correctly?`);
}

writeFileSync(OPENAPI_FILE, JSON.stringify(document, null, 2) + '\n');
console.log(`${OPENAPI_FILE}: ${paths.length} paths, ${schemas.length} schemas`);
