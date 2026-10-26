import { writeFileSync } from 'node:fs';
import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { MailService } from '../mail/mail.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { buildDocument, OPENAPI_FILE } from './document.js';

/**
 * Writes docs/openapi.json from the controllers and DTOs (DV-72). Run `npm run openapi`.
 *
 * It runs from `dist` on purpose: the `@nestjs/swagger` compiler plugin adds the field metadata to
 * the DTOs while TypeScript compiles them, so the document is only complete after a build. It uses
 * `@nestjs/testing` to read the metadata without booting the real application, so it is a
 * development tool: run it on your machine, not on the server.
 *
 * Only the container is needed, not the outside world: the three services that reach outside (the
 * database, Firebase and the mail server) are replaced with empty objects. Nothing connects, nothing
 * needs credentials, and `init()` is never called. A CI machine with example settings produces
 * exactly the same file as a laptop with real ones.
 */
const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
  .overrideProvider(PrismaService)
  .useValue({})
  .overrideProvider(FirebaseService)
  .useValue({})
  .overrideProvider(MailService)
  .useValue({})
  .compile();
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
