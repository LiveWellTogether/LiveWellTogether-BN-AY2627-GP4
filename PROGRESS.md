# Progress, architecture and code — back end (BN)

Snapshot taken **26 October 2026** (sprint S3). This file answers three questions in one place: where
the back end stands today, how it is put together, and where in the code each piece lives.

Keep it current: when a task lands or a decision changes, update the date and the status tables in
sections 1 and 11. The rest describes code, so it only changes when the code does.

| Where to go for | Document |
|---|---|
| Install, settings, endpoints, Git rules | [`README.md`](README.md) |
| First-day setup, code map, request lifecycle | [`docs/developer-guide.md`](docs/developer-guide.md) |
| Generated API document (paths, bodies, auth) | [`docs/openapi.json`](docs/openapi.json) — `npm run openapi` |
| Server runbook, HTTPS, production checklist | [`docs/deploy/`](docs/deploy) |
| QA feature test plan (DV-64) | [`docs/qa/feature-test-plan.md`](docs/qa/feature-test-plan.md) |

---

## 1. Where the project stands

**Running in production.** `https://23-141-244-185.sslip.io`, serving HTTPS with HSTS, deployed from
`main` by GitHub Actions. Last release: PR #88 (`uat` → `main`, first production release) plus #89
(deploy follow-ups).

**Merged into `uat` and `main`**

The board cards lag behind the code on some of these: DV-03 and DV-64 still show `In Progress`, and
DV-05's card is not on the board at all, even though everything below is merged.

| Task | What it delivered | PR |
|---|---|---|
| DV-01 | Production Docker Compose stack, server runbook, nightly backups | #83, #87 |
| DV-02 | HTTPS, domain, HSTS behind Caddy | #84 |
| DV-03 | Automatic deploy and nightly database backups | #87 |
| DV-05 | Fail fast on incomplete production settings | #85 |
| DV-64 | Feature test plan for all features | #80 |
| DV-23 | Weekly and monthly step summary endpoint | #81 |
| DV-37 | AI prompt evaluation harness (30 profiles, in CI) | #82 |
| SEC-07 | Runtime audit fixes (body-parser, nodemailer, NestJS 12.2) | #86 |

The product board also shows DV-16, DV-18, DV-22, DV-24, DV-25, DV-26, DV-27, DV-28, DV-29, DV-34,
DV-35, DV-36, DV-38, DV-39, DV-40, DV-41, DV-44, DV-45, DV-73, DV-75 and DV-76 as Done.

**Built, in review, not merged** — all four are draft pull requests based on `uat`, CI and gitleaks
green, waiting for the PM:

| Task | Branch | PR | State |
|---|---|---|---|
| DV-06 monitoring and logging | `feat/6-monitoring-and-logging` | #96 | `/health/live`, `/health/ready`, error filter, Sentry hook, `SafeLogger`, log rotation, uptime workflow |
| DV-13 sign-in polish | `feat/18-firebase-signin-polish` | #97 | `{ code, message }` errors with `Accept-Language`, account linking, safer delete-account |
| DV-42 analysis cache and freshness | `feat/44-analysis-cache-freshness` | #98 | unchanged data returns the saved report, `reused: true`, no credit spent |
| DV-72 OpenAPI and onboarding | `feat/58-openapi-developer-guide` | #99 | generated `docs/openapi.json`, CI staleness check, `docs/developer-guide.md` |

Board state of those four: DV-06 and DV-13 are `In Progress`. DV-42 and DV-72 are still `Todo` — the
GitHub token used from the development machine has `read:project` only, so the status has to be
dragged by hand or after `gh auth refresh -s project`.

## 2. System context

```text
Expo app (FN repo)  ──HTTPS──▶  Caddy (TLS, HSTS)  ──▶  API (NestJS, Docker, :3000)  ──▶  PostgreSQL 16
      │                                                        │
      │ Firebase ID token                                      ├──▶ Firebase Admin (verify token, reset link)
      └──────────────▶ Firebase Authentication                 ├──▶ DeepSeek (one call per AI report)
                                                               └──▶ Gmail SMTP (2FA codes, reset links)

GitHub Actions: CI (lint, build, openapi diff, tests, eval, gitleaks) ──▶ main ──▶ deploy over SSH
```

The back end owns identity *after* Firebase: it issues its own access and refresh tokens, ties them to
a device session, and never stores a password.

## 3. How the code is organised

| Folder | Responsibility | Worth knowing |
|---|---|---|
| `src/main.ts` | boot: settings gate, helmet/HSTS, CORS allowlist, global validation | `trust proxy` is on because Caddy is in front |
| `src/app.module.ts` | wiring: modules, controllers, global throttler | rate limit 120/min, tighter per route |
| `src/auth/` | sessions, 2FA, refresh, device trust, password reset, `JwtAuthGuard` | device ids are stored hashed with a pepper from `JWT_REFRESH_SECRET` |
| `src/users/` | `/me`: profile, preferences, export, delete account | export and delete must cover every new table |
| `src/health/` | daily metrics, LiveWell Score, streaks, step summaries | pure logic in `score.ts`, `streak.ts`, `summary.ts` so it is unit-testable |
| `src/groups/` | Together groups, join codes, cheers | preset cheer messages only |
| `src/recipes/` | recipe catalogue | static data, guarded like the rest |
| `src/ai/` | AI reports: consent, quota, cache, prompt, output check, cost log | see section 5 — the most intricate part |
| `src/demo/` | demo account with example data | refuses to run with `NODE_ENV=production` |
| `src/config/` | production settings gate | missing or example values stop the boot |
| `src/prisma/` | `PrismaService` | one client, shared |
| `src/openapi/` | generates `docs/openapi.json` | DV-72, PR #99 |
| `prisma/` | schema + one migration folder per change | migrations are forward-only |
| `deploy/` | `docker-compose.prod.yml`, `Caddyfile`, `deploy.sh`, `backup.sh` | the server runs this folder |

One feature = one folder: controller (HTTP), service (rules), DTO file (input shape), `*.spec.ts`.
Anything that can be pure lives in its own file with no database access.

## 4. Data model

Fourteen tables in `prisma/schema.prisma`:

| Table | Purpose |
|---|---|
| `User` | account, keyed by `firebaseUid` and email |
| `Profile` | display name, avatar, birth date, step goal, main goal |
| `UserPreference` | units, time format, time zone (display only) |
| `DailyMetric` | the v2 metrics table: one row per user, date and type, with `source` |
| `DailyActivity` | legacy daily steps, still read by the summary endpoint |
| `TrustedDevice`, `RefreshToken`, `EmailOtp` | 2FA and session state |
| `Group`, `GroupMember`, `GroupCheer` | Together |
| `AiConsent` | which consent text version the user accepted, and when they withdrew |
| `AiReport` | one report: period, days recorded, language, summary, insights, actions, `sample`, `idempotencyKey`, `inputHash` |
| `AiUsage` | one row per DeepSeek call: status, tokens, cost, duration. No health data |

Every table hangs off `User` with `onDelete: Cascade`, which is what makes account deletion one call.

## 5. The AI report pipeline

`POST /ai/reports` runs these checks in this order, and the order is deliberate:

1. **Idempotency** — the same `Idempotency-Key` returns the report from the first attempt (DV-40).
2. **One at a time** — a user with a report in flight gets `busy`, so the quota cannot be raced.
3. **Age and consent** — 18 or over, and consent to the current `AI_CONSENT_VERSION`.
4. **Build the summary** — `ai-summary.ts` produces the only data the model ever sees: 7 days of
   numbers, weekday, age *band*, step goal, main goal. No name, email, photo, exact birth date,
   height, weight or ids.
5. **Enough data** — no records is `noData`; fewer than 7 days needs `confirmFewDays`.
6. **Freshness (DV-42, PR #98)** — a fingerprint of period + summary + language; a match returns the
   earlier report with `reused: true` and spends nothing. Placed before the quota so a user with no
   credits left can still read a report they already paid for.
7. **Monthly quota** — 5 reports per calendar month in the user's time zone; the demo account has no
   limit (only possible with `DEMO_MODE`, which production refuses).
8. **Availability** — no API key (`off`), monthly budget reached (`budget`), or the circuit breaker
   open after 3 failures in a row (`down`, 5 minutes).
9. **The call** — `DeepSeekClient` with a time-out, one retry on a server error, then
   `parseAnswer` checks the JSON shape and keeps 3 insights and 3 actions.
10. **Record and alert** — report + `AiUsage` row in one transaction; an alert email once a month when
    estimated spending passes 80% of `AI_MONTHLY_BUDGET_USD`.

## 6. Security and privacy decisions

- **No passwords in this system.** Firebase proves identity; the API issues its own tokens with a
  `sid` claim so signing out a device invalidates access immediately.
- **Data minimisation before the AI call** is a hard rule, not a prompt request: the model receives
  numbers only (`src/ai/ai-summary.ts`).
- **No personal data in logs.** `SafeLogger` redacts emails, JWTs, bearer tokens and any
  password/token/otp/code value (PR #96, DV-06).
- **Secrets only in the environment.** `.env` locally, `.env.production` on the server, never in Git;
  gitleaks runs in CI on every push.
- **Fail fast on bad production settings** — `src/config/production-settings.ts` refuses to boot with
  a missing or example value.
- **Input is validated, not trusted** — `whitelist` + `forbidNonWhitelisted`, so unknown fields are
  rejected before any code runs.
- `npm audit` runs in CI **report only**: findings are tracked, not silently swallowed.

## 7. Deployment and operations

| Piece | What it does |
|---|---|
| `deploy/docker-compose.prod.yml` | `api`, `db`, `caddy` on the server |
| `deploy/Caddyfile` | TLS certificates and HSTS |
| `deploy/deploy.sh` | backup → build → `prisma migrate deploy` → recreate api → wait for healthy |
| `deploy/backup.sh` | nightly dump plus one before every deploy |
| `.github/workflows/deploy-production.yml` | after CI passes on `main`: `git archive` over SSH, run `deploy.sh`, smoke test over HTTPS. Only the newest `main` deploys |
| `.github/workflows/ci.yml` | PostgreSQL 16 service, lint, build, openapi diff, tests, prompt evaluation |
| `.github/workflows/gitleaks.yml` | secret scan |

The server holds no GitHub credentials; code arrives as an archive, `.env.production` and `REVISION`
stay on the box.

## 8. Tests and checks

| Command | Covers | Needs |
|---|---|---|
| `npm test` | unit + HTTP integration against real PostgreSQL | Docker DB, migrated |
| `npm run eval:ai` | the AI prompt contract over 30 profiles, writes `reports/ai-eval.md` | nothing external |
| `npm run openapi` | regenerates `docs/openapi.json` | nothing external |
| `npm run lint` / `npx nest build` | style / production build | — |

Counts today: **114 tests** on `uat` with PR #99 applied, **121** with PR #98 applied (DV-42 adds 10).
Database-backed files are skipped by default; `RUN_WELLNESS_DB_TESTS=1` and `RUN_DEVICE_DB_TESTS=1`
enable them, and CI always sets both.

## 9. Conventions we keep

- Branch `type/issue-number-3-to-5-words` from `uat`; commit `type: what changed` in the present tense.
- Nothing goes straight into `uat` or `main`; every change is a pull request, and a task branch stays a
  **draft** until the PM has seen it.
- One migration folder per schema change, committed with the schema; run `npx prisma generate` after.
- Run `npm run openapi` whenever a route or DTO changes — CI fails on a stale document.
- A new rule needs a test that fails without the change; a new table needs its export and delete path.

## 10. Picking this up after a break

```bash
git switch uat && git pull
docker compose up -d db
npx prisma generate && npx prisma migrate deploy
npm test && npx oxlint src/ && npx nest build
gh pr list --state open          # what is waiting for review
```

Local branches with work in progress: `feat/6-monitoring-and-logging`,
`feat/18-firebase-signin-polish`, `feat/44-analysis-cache-freshness`,
`feat/58-openapi-developer-guide` (all pushed, all draft PRs).

## 11. Open items

| Item | Who | Note |
|---|---|---|
| Sentry project + `SENTRY_DSN` | Whoever owns DV-06 | Without it the acceptance check "sample error appears in the tracker" cannot be shown; errors still go to JSON logs |
| `ALERT_WEBHOOK_URL` (Slack/Teams) | Optional | Without it the uptime workflow opens a GitHub issue instead |
| Rotate the Firebase service account and Gmail App Password | Team + PM | Deliberately deferred; production is live, so this is now the highest-value security chore |
| Branch protection on `main` | PM | `main` triggers production deploys and is currently unprotected |
| An Azure staging server | PM | Would let DV-72's "Swagger page in staging only" be met literally; today the document is a file and no page is served |
| DV-42: should a language change spend a credit? | PM | Current rule: yes, because the wording differs. Easy to change |
| Board status for DV-42 / DV-72 | Anyone with `project` scope | Both are still `Todo` while their PRs are open |
| App-side follow-ups (FN repo) | App team | Send `Accept-Language`, send an `Idempotency-Key`, and treat `reused: true` as "this answer cost nothing" |
| `npm audit` findings | Team | Report-only in CI; fix in a dedicated branch |
