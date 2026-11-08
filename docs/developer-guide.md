# Developer guide — back end (BN)

Written for a new developer joining Group 4 (KV6014). The `README` is the reference for settings,
endpoints and Git rules; this guide is the **path through it**: what to install, in what order, what
to check after each step, and where things live once it runs.

Allow about 30 minutes for section 2. Nothing else here needs to be read first.

---

## 1. What you are joining (2 minutes)

| Piece | What it is |
|---|---|
| This repository | NestJS 12 REST API + PostgreSQL, TypeScript ESM, Prisma 6, Vitest |
| Sign-in | Firebase Authentication proves who the user is; this API issues its own JWT access and refresh tokens |
| AI reports | One DeepSeek call per report. The prompt only ever receives the minimised summary in `src/ai/ai-summary.ts` (no name, email, exact date of birth or ids) |
| The app | A separate Expo repository, `LiveWellTogether-FN-AY2627-GP4`. It calls this API at `http://localhost:3000` |
| Production | `https://23-141-244-185.sslip.io`, deployed from `main` by `.github/workflows/deploy-production.yml` |

Two long-lived branches, `uat` (testing) and `main` (production). Nobody commits to them directly;
everything goes through a feature branch and a pull request. The rules are in `README` §9.

## 2. Set up in about 15 minutes

Do these in order. The **check** column is how you know the step worked.

| # | Do this | Check |
|---|---|---|
| 1 | Install Node 24, Docker Desktop, Git and VS Code | `node -v` prints `v24…`; `docker ps` answers |
| 2 | `gh repo clone LiveWellTogether/LiveWellTogether-BN-AY2627-GP4` then `cd LiveWellTogether-BN-AY2627-GP4` | the folder has `src`, `prisma`, `docs` |
| 3 | `npm ci` | finishes without `ERESOLVE` |
| 4 | `Copy-Item .env.example .env` (macOS/Linux: `cp`) | the file exists and is **never** committed |
| 5 | Ask the PM for the Firebase service account, Gmail App Password and DeepSeek key; fill them into `.env`. Add `MAIL_DRY_RUN=true` so 2FA codes print in the terminal | `README` §4 lists every value |
| 6 | `docker compose up -d db` | `docker ps` shows `livewell-db` as `healthy` |
| 7 | `npx prisma generate` then `npx prisma migrate deploy` | "All migrations have been successfully applied" |
| 8 | `npx nest build` then `node dist/main.js` | "Nest application successfully started"; <http://localhost:3000> shows `Hello World!` |

Optional but recommended for demos and screenshots: add `DEMO_MODE=true` to `.env` and restart. You
then get `demo@example.com` / `Demo2026!` with 14 days of data, two friends and a group — see
`README` §6. **Never** put `DEMO_MODE` on `uat` or production; the API refuses to start there.

While you are developing, `npm run start:dev` rebuilds on save; the build-and-run pair above is the
quickest way to check that the compiled output works, which is what production runs.

## 3. Where things live

| Path | What you will find |
|---|---|
| `src/app.module.ts` | the whole wiring: modules, controllers, global throttler |
| `src/main.ts` | boot: production settings check, helmet/HSTS, CORS, validation pipe |
| `src/auth/` | sign-in, 2FA, refresh tokens, device sessions, password reset, the JWT guard |
| `src/users/` | `/me`: profile, preferences, export, delete account |
| `src/health/` | daily metrics, score, streak, step summaries, pure helpers (`score.ts`, `streak.ts`, `summary.ts`) |
| `src/groups/` | Together groups, join codes and cheers |
| `src/recipes/` | recipe catalogue |
| `src/ai/` | AI reports, consent, quota, circuit breaker, prompt and output checks, evaluation harness |
| `src/openapi/` | generates `docs/openapi.json` (section 6) |
| `src/config/` | production settings gate, refused at boot when a value is missing |
| `prisma/schema.prisma` | the database model, one migration folder per change |
| `docs/deploy/` | server runbook, HTTPS, monitoring, production checklist |
| `docs/qa/` | the feature test plan |

A feature is usually one folder: controller (HTTP), service (rules), DTO file (input shape) and a
`*.spec.ts` next to them. Pure logic lives in its own file so it can be unit-tested without the
database — `src/health/streak.ts`, `src/ai/ai-summary.ts` and `src/ai/ai-freshness.ts` are examples.

## 4. The shape of one request

1. **Guard**: `JwtAuthGuard` checks the access token and sets `request.userId`. Anything public opts
   out; everything else is guarded at controller level.
2. **Validation**: `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })` rejects unknown
   fields and wrong types before your code runs. Declare the shape as a DTO class.
3. **Rules** live in the service. Nothing in a controller should query the database directly except
   the small ones that read a single table.
4. **Errors** are thrown as `{ code }` (`BadRequestException({ code: 'noData' })`) and come back to
   the app as `{ code, message }`; the message follows `Accept-Language` where the text matters
   (sign-in). Clients switch wording on `code`, never on the message.
5. **Rate limits**: a general 120/minute, tighter on the expensive routes (sign-in, 2FA, AI reports).
6. **Privacy**: no personal data in logs (`SafeLogger`), no health data in the AI prompt beyond the
   minimised summary, and every new table needs a line in the delete-account and export paths.

## 5. The daily loop

```bash
git switch uat && git pull
git switch -c feat/42-short-description      # type/issue-number-3-to-5-words
# ... make the change, with a test ...
npm test && npx oxlint src/ && npx nest build
git add <the files you changed>              # never .env, never dist/
git commit -m "feat: what changed, in the present tense"
git push -u origin feat/42-short-description
gh pr create --draft --base uat --fill
```

`npm test` needs the Docker database to be up and migrated. The full rules (branch names, commit
messages, release flow to `main`) are in `README` §9.

## 6. The API document

`docs/openapi.json` is generated **from the code**: the paths come from the controller decorators, the
request bodies from the DTO classes, and `@ApiBearerAuth()` marks the routes that need a token.

```bash
npm run openapi        # rebuilds and writes docs/openapi.json
```

It is a file rather than a Swagger page on purpose: production is one public server and there is no
staging environment to hide a documentation page in (DV-72 decision, PM-approved). To read it:

- import it into Postman or Insomnia ("Import → file"), or
- open it in the VS Code extensions "OpenAPI (Swagger) Editor" / "Swagger Viewer", or
- `npx @redocly/cli preview-docs docs/openapi.json` for a browsable page on your own computer.

Commit the regenerated file with your change: CI runs `npm run openapi` and fails when the committed
copy differs from what the code produces, so the document cannot drift.

When you add a route, add `@ApiTags('area')` to its controller if the area is new, and
`@ApiBearerAuth('access-token')` when the route needs a token. Everything else is automatic.

## 7. Tests: what to run when

| Command | What it covers | Needs |
|---|---|---|
| `npm test` | everything: unit + HTTP integration against real PostgreSQL | Docker database, migrated |
| `npx vitest run src/ai` | one folder while you work | Docker database for the integration file |
| `npm run eval:ai` | the AI prompt contract over 30 profiles, writes `reports/ai-eval.md` | nothing external (model is mocked) |
| `npm run openapi` | regenerates the API document | nothing external |
| `npm run lint` | `oxlint` | — |
| `npx nest build` | the production build | — |

CI runs all of them on every push and pull request. Two optional flags unlock database-backed files
that are skipped by default:

```powershell
$env:RUN_WELLNESS_DB_TESTS='1'; $env:RUN_DEVICE_DB_TESTS='1'
npm test
```

Integration tests create their own fixture users and delete them afterwards; they never touch real
accounts.

## 8. Common first-day problems

| Symptom | Cause and fix |
|---|---|
| `EPERM` or `EBUSY` while running `npx prisma generate` | the API is running and holds the engine DLL. Stop it, run generate, start again |
| Nine tests fail with `shareStreak` / `groupCheers` / `userId_idempotencyKey` | stale Prisma client after a migration. `npx prisma generate` |
| `Can't reach database server at localhost:5432` | the Docker database is not running: `docker compose up -d db` |
| Sign-in works but no 2FA email arrives | set `MAIL_DRY_RUN=true` and read the code in the terminal (`README` §4) |
| `DEMO_MODE is on` in a deployed environment | never set it there; the API refuses to start with `NODE_ENV=production` |
| `git push` rejected | you are on `uat` or behind it: `git switch uat && git pull`, then rebase your branch |

More in `README` §10.

## 9. Before your first pull request

- [ ] `npm test`, `npm run lint` and `npx nest build` all pass on your machine.
- [ ] `npm run openapi` is regenerated and committed if you touched a controller or DTO.
- [ ] A new rule has a test that fails without your change.
- [ ] No `.env`, service-account file, key or token in the diff (`git status` before `git add`).
- [ ] The pull request says what changed, why, and how it was checked; it is linked to its issue.
