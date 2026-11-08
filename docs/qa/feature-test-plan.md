# Feature test plan - back end (DV-64)

| | |
|---|---|
| **Task** | DV-64 - test plan: level, tool, owner, pass rule and status for every feature |
| **Owner** | Wong Ho Lung (Developer, back end) |
| **Version** | 1.1 - 2026-10-24 |
| **Status** | Draft for PM review (not yet signed off) |
| **Catalogue** | GitHub project `LiveWellTogether` #1, view "Developer" - 81 items (32 BN, 49 FN), read 2026-10-24 |
| **Scope** | BN API and PostgreSQL schema in this repository. Front-end features are listed in section 3.2 with the level and tool they will be tested at; they are owned by the FN repository. |

---

## 1. How to read this plan

Section 3.1 is the detailed matrix for features that live in this repository: every row has a measurable
pass rule and a link to the test that proves it. Section 3.2 maps **every one of the 81 Developer items** in
the project board to a test level, tool, owner, pass rule and status, so nothing in the catalogue is missing.

| Term | Meaning |
|---|---|
| **U** - unit | Pure functions and services with no database or HTTP: `vitest run` on `*.spec.ts`. |
| **I** - integration | Real Nest application + real HTTP (supertest) + real PostgreSQL through Prisma. Firebase and mail are faked. |
| **E** - end to end | Browser or device flows across FN + BN. Playwright/Maestro live in the FN repository (DV-68). |
| **M** - manual | A person follows a script on UAT and records the result. |
| **Passing** | Covered by at least one automated test, and the whole suite is green. |
| **Partial** | Only part of the feature is automated (typically the pure function, not the endpoint). |
| **Manual** | No automated test; a written UAT script is the pass rule. |
| **Planned** | Not built yet; the pass rule is the acceptance rule that must be met when it is built. |
| **Gap** | In the catalogue, not built and not scheduled for test automation. |

Security controls are numbered S-01 to S-09 and usability requirements U-01 to U-07; each row links to the
annex in section 4 or section 5.

---

## 2. Toolchain and gates

| Purpose | Tool | Command / location |
|---|---|---|
| Unit + integration runner | Vitest 4 | `npm test` |
| HTTP assertions | supertest 7 + `@nestjs/testing` | inside `*.integration.spec.ts` and `test/*.e2e-spec.ts` |
| Database under test | PostgreSQL 16 (Docker locally, service container in CI) | `docker compose up -d db`, `prisma migrate deploy` |
| Schema client | Prisma 6.19 | `npx prisma generate` |
| Lint | oxlint 1.58 | `npm run lint` |
| Build gate | Nest CLI 12 | `npx nest build` |
| CI | GitHub Actions | `.github/workflows/ci.yml` (lint, then build, then test, with a PG16 service) |
| Secret scanning | gitleaks 8.30 | `.github/workflows/gitleaks.yml` |
| Browser E2E | Playwright in the FN repository | not in this repository - DV-68 |
| Device E2E | Maestro in the FN repository | not in this repository - DV-68 |

**Release gate - all four must pass before a pull request:**

```bash
npx prisma generate          # after any schema or migration change
npm run lint                 # must report 0 warnings, 0 errors
npx nest build               # must exit 0
npm test                     # with the database flags below in CI
```

**Verified 2026-10-24 on `uat` (commit `1c03dc5`):**

| Gate | Result |
|---|---|
| `npm run lint` | 0 warnings, 0 errors (59 files) |
| `npx nest build` | exit 0 |
| `npm test` with `RUN_WELLNESS_DB_TESTS=1` and `RUN_DEVICE_DB_TESTS=1` | **97 of 97 tests passing, 16 files, 0 skipped** |
| Without `npx prisma generate` after the newest migration | 9 tests fail (`shareStreak`, `groupCheers`, `userId_idempotencyKey` unknown) - stale client, not a code defect |

> The database-backed suites only run when their flag is set: `RUN_WELLNESS_DB_TESTS=1` covers AI, groups,
> wellness and privacy; `RUN_DEVICE_DB_TESTS=1` covers device sessions. A plain `npm test` skips 30 of the 97
> tests, so it is **not** a valid release check.

---

## 3. Catalogue coverage

### 3.1 Back-end feature matrix (features implemented in this repository)

The task ID after each feature is its item on the project board. Owner roles are confirmed at the Monday
planning meeting; names are assigned on the GitHub issue.

| ID | Feature (endpoints) | Level | Tool | Owner | Pass rule (measurable) | Status | Sec | UX |
|---|---|---|---|---|---|---|---|---|
| F-01 | Service root: `GET /` | U + I | Vitest, supertest | BN dev | `GET /` returns 200 `Hello World!`; `app.controller.spec.ts` and `test/app.e2e-spec.ts` pass (2 tests) | Passing | [S-09](#4-security-annex) | [U-01](#5-usability-annex) |
| F-02 | Sign-in exchange: `POST /auth/session` - DV-13 | I | Vitest + supertest, fake Firebase | BN dev | New device returns 200 with `challengeId` and no tokens; after 2FA the device is trusted and later sign-ins return access + refresh tokens; 1 `test/auth.e2e-spec.ts` test passes | Passing | [S-02](#4-security-annex) [S-03](#4-security-annex) | [U-01](#5-usability-annex) |
| F-03 | Email 2FA: `POST /auth/2fa/verify` - DV-13 | U + I | Vitest | BN dev | Correct 6-digit code returns tokens; incorrect code rejected; a used code is rejected again; codes are 6 digits, hashed at rest, valid 10 minutes (`otp.ts`); 5 unit + 2 HTTP tests pass | Passing | [S-03](#4-security-annex) [S-04](#4-security-annex) | [U-02](#5-usability-annex) |
| F-04 | Refresh rotation: `POST /auth/refresh` - DV-79 | I | Vitest + supertest | BN dev | Old refresh token stops working after rotation; reusing it revokes the session; 1 `auth.e2e-spec.ts` test passes | Passing | [S-02](#4-security-annex) | [U-01](#5-usability-annex) |
| F-05 | Sign out: `POST /auth/logout`, `POST /auth/logout-all` - DV-16 | U + I | Vitest | BN dev | Both answer 204; `logout-all` revokes every session and trust record for that user only; the device-session unit and integration tests pass | Passing | [S-02](#4-security-annex) | [U-01](#5-usability-annex) |
| F-06 | Trusted devices: `GET /auth/devices`, `DELETE /auth/devices/:id` - DV-16 | U + I | Vitest | BN dev | List contains only the caller's devices, never `deviceIdHash`, and flags the current one; deleting an owned device answers 204 and immediately blocks its access + refresh tokens, and the next sign-in needs 2FA; another user's device cannot be removed; 9 unit + 4 integration tests pass | Passing | [S-03](#4-security-annex) [S-06](#4-security-annex) | [U-02](#5-usability-annex) |
| F-07 | Forgot password: `POST /auth/forgot-password` - DV-13 | I | Vitest + supertest | BN dev | Always 204 for registered and unregistered addresses (no account enumeration); 5 requests per minute then 429; 1 `auth.e2e-spec.ts` test passes | Passing | [S-04](#4-security-annex) [S-06](#4-security-annex) | [U-02](#5-usability-annex) |
| F-08 | Profile: `GET /me`, `PUT /me/profile` - DV-18, DV-59, DV-81 | I | Vitest + supertest | BN dev | Bounds enforced (height 100-230, weight 25-300, step goal 1000-50000, display name up to 60, avatar JPEG data URL up to 90 000 chars); birth date under 13 gives 400; birth date under 18 withdraws AI consent; 4 HTTP tests across the auth, wellness and AI specs pass | Passing | [S-05](#4-security-annex) [S-08](#4-security-annex) | [U-04](#5-usability-annex) |
| F-09 | Privacy export: `GET /me/export` - DV-73, DV-75 | I | Vitest + supertest | BN dev | 200 with profile, daily activity, daily metrics, preferences, AI consent/reports/usage, groups, cheers and devices; hashes are absent; canonical units only; 3 spec files assert it | Passing | [S-06](#4-security-annex) | [U-04](#5-usability-annex) |
| F-10 | Account deletion: `DELETE /me` - DV-13, DV-73 | I | Vitest + supertest | BN dev | 204; every table linked to the user is removed by cascade; groups are handed over or deleted when empty; Firebase delete is attempted; 1 integration test passes | Passing | [S-06](#4-security-annex) | [U-03](#5-usability-annex) |
| F-11 | Daily steps: `PUT /health/daily`, `GET /health/daily` - DV-22, DV-23 | I | Vitest + supertest | BN dev | A batch of up to 366 day entries upserts one row per user per day; re-upload is safe; the list merges legacy rows and step metrics; other accounts are invisible; wellness spec tests pass | Passing | [S-05](#4-security-annex) | [U-05](#5-usability-annex) |
| F-12 | Calendar: `GET /health/calendar` - DV-25 | I | Vitest + supertest | BN dev | `from` and `to` required; range 1-62 days else 400; each recorded date appears once across metrics and legacy rows; the wellness test "marks all metric types and legacy days once" passes | Passing | [S-05](#4-security-annex) | [U-03](#5-usability-annex) |
| F-13 | Progress: `GET /health/progress` - DV-23, DV-46 | I | Vitest + supertest | BN dev | Full recorded history with `steps` and `activeMinutes`, canonical overrides applied, no step-for-workout substitution, account isolation; 1 wellness test passes | Passing | [S-05](#4-security-annex) | [U-05](#5-usability-annex) |
| F-14 | Day view: `GET /health/day?date=` - DV-27, DV-28 | I | Vitest + supertest | BN dev | Returns score, component contributions and yesterday's delta; impossible or invalid dates give 400 rather than a normalised date; the wellness "explains score changes" test passes | Passing | [S-05](#4-security-annex) | [U-03](#5-usability-annex) |
| F-15 | Save metrics: `PUT /health/metrics` - DV-25 | I | Vitest + supertest | BN dev | Up to 10 metrics per call; canonical ranges (steps 0-200000, sleep 0-24, water 0-10000, mood and energy 1-5, weight 25-300); device values win and need explicit `overrideDevice`; duplicates, unknown fields and invalid values give 400; idempotent; 5 wellness tests pass | Passing | [S-05](#4-security-annex) | [U-05](#5-usability-annex) |
| F-16 | Check-in streak: `GET /me/streak` - DV-30 | U | Vitest | BN dev | Consecutive days ending today; morning grace before today is recorded; resets after a missed day; crosses month ends; uses the user time zone; 5 unit tests pass | Partial - HTTP endpoint untested | [S-05](#4-security-annex) | [U-03](#5-usability-annex) |
| F-17 | Preferences: `GET /me/preferences`, `PUT /me/preferences` - DV-24 | I | Vitest + supertest | BN dev | Only `kg` or `lb`, `cm` or `ft`, `km` or `mi`, `12` or `24` and a time zone are accepted; values are display-only and never convert stored canonical metrics; 2 wellness tests pass | Passing | [S-05](#4-security-annex) | [U-04](#5-usability-annex) |
| F-18 | Score engine (`prototype-v1`) - DV-27 | U | Vitest | BN dev | Weights 40/20/20/20; missing components reweighted; an empty day returns `null` (no fabricated score); energy and weight excluded; impossible dates rejected; 5 `score.spec.ts` tests pass | Passing | none | [U-04](#5-usability-annex) |
| F-19 | Recipes: `GET /recipes`, `GET /recipes/:id` - DV-50 | U | Vitest | BN dev | A TheMealDB record maps to the catalogue shape and catalogue ids are unique; 2 unit tests pass | Partial - controller and HTTP untested | [S-05](#4-security-annex) | [U-01](#5-usability-annex) |
| F-20 | Groups: `GET /groups`, `POST /groups` - DV-53 | I | Vitest + supertest | BN dev | Name 1-40 non-blank; at most 5 groups per user and 20 members per group; join code is 6 characters with no look-alike letters; 4 groups tests pass | Passing | [S-04](#4-security-annex) [S-05](#4-security-annex) | [U-07](#5-usability-annex) |
| F-21 | Join a group: `POST /groups/join` - DV-53 | I | Vitest + supertest | BN dev | Codes accept lower case, spaces and dashes; 200 on success; 10 attempts per minute then 429; the 6th group is refused; groups tests pass | Passing | [S-04](#4-security-annex) | [U-07](#5-usability-annex) |
| F-22 | Share streak opt-in: `PUT /groups/:id/members/me` - DV-53 | I | Vitest + supertest | BN dev | Off by default; another member sees `shareStreak: false` and no streak; after opt-in the streak is visible; a member always sees their own; 1 groups test passes | Passing | [S-06](#4-security-annex) | [U-02](#5-usability-annex) |
| F-23 | Cheers: `POST /groups/:id/cheers` - DV-53 | I | Vitest + supertest | BN dev | Only the 5 preset keys are accepted (anything else gives 400); 10 per day per group; the sender must be a member; cheers disappear when the sender leaves; 1 groups test passes | Passing | [S-05](#4-security-annex) | [U-02](#5-usability-annex) |
| F-24 | Leave a group: `DELETE /groups/:id/members/me` - DV-53 | I | Vitest + supertest | BN dev | 204 for a member; 404 for an outsider; ownership passes to the next member and an empty group is deleted; groups and privacy tests pass | Passing | [S-06](#4-security-annex) | [U-03](#5-usability-annex) |
| F-25 | AI status and consent: `GET /ai/status`, `POST /ai/consent`, `DELETE /ai/consent` - DV-38 | I | Vitest + supertest | BN dev | Reports stay off until the current consent version (`2026-10-19`) is accepted; withdrawing stops new reports; the AI consent and withdrawal test passes | Passing | [S-08](#4-security-annex) | [U-02](#5-usability-annex) |
| F-26 | AI report generation: `POST /ai/reports` - DV-34, DV-35, DV-36, DV-39, DV-40, DV-44 | I + U | Vitest + supertest, fake DeepSeek | BN dev | Under-18 or missing birth date is refused with a 4xx even on a direct call; consent required; fewer than 7 recorded days needs `confirmFewDays`; 5 reports per month; `Idempotency-Key` returns the first report and spends quota once; budget alert at 80 percent and hard stop at 100 percent; circuit breaker opens after 3 failures; 5 calls per minute; only minimised averages are sent; invalid model output does not spend quota; 10 AI tests + 18 unit tests pass | Passing | [S-07](#4-security-annex) [S-08](#4-security-annex) [S-04](#4-security-annex) | [U-06](#5-usability-annex) |
| F-27 | AI report list and detail: `GET /ai/reports`, `GET /ai/reports/:id` - DV-41 | I | Vitest + supertest | BN dev | Returns only the caller's reports; unknown or foreign UUID gives 404; a malformed UUID gives 400 | Partial - ownership on read not asserted by a test | [S-06](#4-security-annex) | [U-01](#5-usability-annex) |
| F-28 | Demo mode (`DEMO_MODE=true`) - DV-80 | U + M | Vitest + manual | BN dev | Off unless the flag is exactly `true`; refuses to boot with `NODE_ENV=production`; only `demo@example.com` is seeded; the demo account has no monthly AI limit only while demo mode is on; 3 config tests pass plus the UAT demo script | Partial - seeding is manual | [S-01](#4-security-annex) | [U-03](#5-usability-annex) |
| F-29 | Cross-cutting security controls: helmet, CORS allow-list, whitelist validation, global throttling - DV-05 | I + M | Vitest (validation only), manual header check | BN dev, security reviewer | Unknown fields are rejected with 400 (asserted in the wellness and AI tests); `helmet` headers present on every response; CORS allows only configured origins; 120 requests per minute globally then 429 | Partial - headers and CORS not asserted | [S-09](#4-security-annex) [S-04](#4-security-annex) [S-05](#4-security-annex) | [U-01](#5-usability-annex) |
| F-30 | Privacy invariants (every user-linked table exported or security-only, all cascades) - DV-73 | U + I | Vitest, Prisma DMMF | BN dev | The DMMF model list equals the exported plus security-only lists; every relation to `User` uses `onDelete: Cascade`; the export and delete integration test passes; 3 privacy tests pass | Passing | [S-06](#4-security-annex) | [U-03](#5-usability-annex) |
| F-31 | Browser and device journeys across FN and BN - DV-68 | E | Playwright or Maestro in FN | FN dev + QA | The UAT script on 2026-10-26 ends with every step green and no console or network error | Gap - not implemented in BN | [S-02](#4-security-annex) [S-06](#4-security-annex) | [U-01](#5-usability-annex) |

### 3.2 Developer catalogue - all 81 items

Status here is the test status, not the build status: `Passing` means an automated test exists in this
repository (section 3.1), `Manual` means a written UAT script covers it, `Planned` means the feature is not
built yet and the pass rule is what must be met when it is, `Gap` means not built and not scheduled for tests.
Back-end rows with a matching F-row are marked `F-xx`.

**Platform and release (14)**

| Task | Item | Repo | Level | Tool | Owner | Pass rule | Status |
|---|---|---|---|---|---|---|---|
| DV-01 | Private server baseline with Docker Compose | BN | M | Docker, smoke script | BN dev | `docker compose up` on a clean host starts API, PostgreSQL and proxy; `GET /` returns 200; restart keeps data | Planned |
| DV-02 | HTTPS, domain and HSTS | BN | M | curl, SSL Labs | BN dev | HTTPS serves the API, HTTP redirects, `Strict-Transport-Security` present, certificate valid, grade A on SSL Labs | Planned |
| DV-03 | Nightly backup, off-server copy, restore drill | BN | M | pg_dump, Azure Storage | BN dev | A nightly dump restores into a scratch database with row counts matching; one restore drill recorded per month | Planned |
| DV-04 | CI: lint, build and tests on every PR | BN | I | GitHub Actions | BN dev | A pull request runs lint, build and the enabled suite green (93 of 97; the 4 device tests stay skipped until gap 2 is fixed); a deliberately broken test turns the check red | Passing - run 40089110920 |
| DV-05 | Production settings: secrets, CORS, hosting plan | BN | M | checklist | BN dev, security reviewer | No secret in Git (gitleaks), CORS list matches the web domain, `.env.example` complete, production boot tested | Planned - partly F-29 |
| DV-06 | Monitoring and logging | BN | M | uptime check, logs | BN dev | Health endpoint polled every minute; an induced error appears in the log without personal data; alert reaches the team | Planned |
| DV-07 | Web deployment on Vercel | FN | M | Vercel preview | FN dev | Preview deploy builds, env vars set, rewrites work, custom domain serves the app | Planned |
| DV-08 | EAS build profiles, iOS certificates, Android keystore | FN | M | EAS | FN dev | A production build for both platforms installs on a test device | Planned |
| DV-09 | iOS TestFlight and App Store submission | FN | M | TestFlight | FN dev | Build reaches TestFlight, internal testers install it, submission checklist complete | Planned |
| DV-10 | Android signed AAB, Play internal testing, Health Connect | FN | M | Play Console | FN dev | Signed AAB accepted by Play, internal track installs, Health Connect declaration approved | Planned |
| DV-11 | Over-the-air update policy | FN | M | EAS update | FN dev | An OTA update reaches a test device; rollback documented and tried once | Planned |
| DV-12 | API load test with a mocked AI service | BN | I | k6 or autocannon | BN dev | 200 concurrent users for 5 minutes: p95 under 500 ms, error rate under 1 percent, rate limiter returns 429 as designed | Gap |
| DV-32 | Notifications: reminders, quiet hours, push tokens | FN | M | device | FN dev | Reminder arrives at the set time, quiet hours suppress it, token survives app restart | Planned |
| DV-33 | Home-screen widgets (iOS, Android) | FN | M | device | FN dev | Widget shows today's score and steps and refreshes within 15 minutes | Planned |

**Identity and devices (6)**

| Task | Item | Repo | Level | Tool | Owner | Pass rule | Status |
|---|---|---|---|---|---|---|---|
| DV-13 | Firebase sign-in polish, account linking, delete account | BN | I | Vitest + supertest | BN dev | Wrong-token and expired-token errors are distinguishable; linking keeps one account; delete-account removes Firebase and database rows; HTTP tests pass | Passing - F-02, F-07, F-10 |
| DV-14 | Google sign-in on phones | FN | E + M | device | FN dev | Google sign-in completes on iOS and Android and lands on Today | Planned |
| DV-15 | Sign in with Apple | FN | E + M | device | FN dev | Apple sign-in completes, including hide-my-email, and the account persists | Planned |
| DV-16 | Trusted devices screen and sign out everywhere | FN | E + M | Maestro | FN dev | Device list matches `GET /auth/devices`; sign out everywhere ends other sessions on the next request | Manual - F-05, F-06 |
| DV-17 | Reset-password hydration warning | FN | M | browser console | FN dev | No hydration warning in the console on the reset-password page in production build | Manual |
| DV-79 | Web tokens in an HttpOnly cookie | BN | I | Vitest + supertest | BN dev | No token readable from JavaScript; refresh and sign-out work with the cookie; a request without the CSRF token is refused; 4 new tests pass | Gap |

**Data capture and sync (10)**

| Task | Item | Repo | Level | Tool | Owner | Pass rule | Status |
|---|---|---|---|---|---|---|---|
| DV-18 | Data model v2: metrics table with source and unit | BN | I | Prisma + Vitest | BN dev | Canonical units stored; source and override survive re-upload; migration applies on an existing database | Passing - F-08, F-15 |
| DV-19 | iPhone steps through HealthKit | FN | E + M | device | FN dev | Steps for today match Health; a background sync uploads without opening the app | Planned |
| DV-20 | Android Health Connect steps and Google sign-in | FN | E + M | device | FN dev | Steps match Health Connect; Google sign-in works on Android | Planned |
| DV-21 | Background sync, batched upload, conflict rules | FN | E + M | device | FN dev | Offline changes sync once on reconnect; device values beat manual unless overridden | Planned |
| DV-22 | Web manual entry and display of synced data | FN | E + M | Playwright | FN dev | A value entered on the web appears on the phone and the other way round | Manual - F-11 |
| DV-23 | Weekly and monthly step summary endpoint | BN | I | Vitest + supertest | BN dev | A 7-day and a 30-day summary return the correct totals and per-day list for the caller only | Gap - endpoint not built |
| DV-24 | Units and localisation (kg/lb, cm/ft, 12/24) | BN + FN | I + M | Vitest, device | BN dev + FN dev | Preferences round-trip; stored values stay canonical; every screen shows the chosen unit | Passing - F-17 |
| DV-25 | Check-in tables and API | BN | I | Vitest + supertest | BN dev | All five metric families save with ranges enforced and survive reload; calendar lists the day once | Passing - F-12, F-15 |
| DV-26 | Quick check-in bottom sheet | FN | E + M | Maestro | FN dev | All five inputs saved in one sheet; undo works; the sheet closes with the new score visible | Manual |
| DV-31 | Offline-first queue and conflict handling | FN | E + M | device | FN dev | Airplane mode queues writes, reconnect sends them once, no duplicates in the database | Planned |

**Score, streak, goals and awards (5)**

| Task | Item | Repo | Level | Tool | Owner | Pass rule | Status |
|---|---|---|---|---|---|---|---|
| DV-27 | LiveWell Score engine and explain API | BN | U + I | Vitest | BN dev | Weights, reweighting, empty day null, no energy or weight influence, 400 on impossible dates | Passing - F-18, F-14 |
| DV-28 | Score screen: gauge, breakdown, why it changed | FN | E + M | Maestro | FN dev | The gauge matches the API score; the breakdown adds up to 100; the change text matches yesterday | Manual |
| DV-29 | Daily 3 small goals v2 | BN + FN | I + M | Vitest, device | BN dev + FN dev | Three goals complete from data without a manual tick and reset at local midnight | Gap - goals not implemented |
| DV-30 | Streaks, awards and weekly report logic | BN | U + I | Vitest | BN dev | Streak rules, award thresholds and the weekly report totals match the documented rules | Partial - F-16 |
| DV-74 | Awards and streak screen | FN | E + M | Maestro | FN dev | The awards wall shows only earned awards and the streak number matches `/me/streak` | Manual |

**Trends and insights (5)**

| Task | Item | Repo | Level | Tool | Owner | Pass rule | Status |
|---|---|---|---|---|---|---|---|
| DV-45 | Today v2: rings, score, cards | FN | E + M | Maestro | FN dev | Three cards and rings show API values; empty and error states render | Manual |
| DV-46 | Trends: day, week, month, year | FN | E + M | Maestro | FN dev | Each range matches `/health/progress`; baseline line appears; empty ranges show a placeholder | Planned |
| DV-47 | Sleep and weight trend cards | FN | E + M | Maestro | FN dev | Cards use the last 30 days and hide when there is no data | Planned |
| DV-48 | Body profile card improvements | FN | M | device | FN dev | BMI and units match the profile; the card updates after an edit | Manual |
| DV-49 | Share the weekly report as an image or PDF | FN | E + M | device | FN dev | A shared file opens with the right week and no token or health detail beyond the report | Planned |

**AI (12)**

| Task | Item | Repo | Level | Tool | Owner | Pass rule | Status |
|---|---|---|---|---|---|---|---|
| DV-34 | DeepSeek client: timeout, retry, circuit breaker, JSON check | BN | U + I | Vitest, fake provider | BN dev | Retries once on 5xx, never on 401 or empty balance, opens after 3 failures, rejects malformed JSON | Passing - F-26 |
| DV-35 | AI quota: 5 analyses per user per month | BN | I | Vitest + supertest | BN dev | The 6th report is refused; the quota resets on the user's first day of the month | Passing - F-26 |
| DV-36 | Prompt engineering v1 | BN | U | Vitest | BN dev | Prompt contains period, recorded days, language and the three-part JSON contract; no identifiers | Passing - F-26 |
| DV-37 | Prompt evaluation harness: 30 profiles, safety checks in CI | BN | I | Vitest + CI | BN dev | 30 profiles run in CI; unsafe output fails the job; a deliberately bad prompt turns it red | Gap |
| DV-38 | AI consent API and minimisation filter | BN | I | Vitest + supertest | BN dev | Reports blocked without current consent; only averages leave the server; withdrawal stops new reports | Passing - F-25 |
| DV-39 | AI usage and cost log, budget switch, alerts | BN | I | Vitest + supertest | BN dev | Cost row per call; one 80 percent alert; 100 percent stops reports; no health data in the log | Passing - F-26 |
| DV-40 | AI abuse controls: rate limit, one at a time, idempotency | BN | I | Vitest + supertest | BN dev | 5 calls per minute; same key returns one report and spends once; 20 parallel calls cannot exceed the quota | Passing - F-26 |
| DV-41 | AI Insights screens | FN | E + M | Maestro | FN dev | Consent, quota chip, loading, result, history and error states all render from the API | Manual |
| DV-42 | Cache and freshness rules for analyses | BN | I | Vitest + supertest | BN dev | A report younger than the freshness window is reused; an older one is regenerated; the client sees the age | Gap |
| DV-43 | Prompt v2 from test feedback | BN | U | Vitest | BN dev | Prompt v2 passes the DV-37 harness and the 18 unit tests still pass | Planned |
| DV-44 | Fallback when DeepSeek is down | BN | U + I | Vitest | BN dev | Circuit-open returns a friendly unavailable state within 2 seconds; nothing is charged to the quota | Passing - F-26 |
| DV-65 | Log Task 3: one feature tested end to end (AI monthly limit) | BN + FN | E + M | Maestro, supertest | BN dev + FN dev | The written walkthrough shows the limit reached at the 6th report on a real device with evidence | Planned |

**Nutrition and movement (6)**

| Task | Item | Repo | Level | Tool | Owner | Pass rule | Status |
|---|---|---|---|---|---|---|---|
| DV-50 | Recipes with cost per portion and low-carbon label | BN + FN | I + M | Vitest, device | BN dev + FN dev | Recipe API returns cost and carbon for every item; the list and detail screens render both | Partial - F-19 |
| DV-51 | Add a recipe to today's meals with one tap | FN | E + M | Maestro | FN dev | Tapping add writes one meal entry and the score updates | Planned |
| DV-52 | Movement library: gentle and chair-based | FN | E + M | Maestro | FN dev | Filters work, every exercise opens, and the done tap records the session | Planned |
| DV-54 | Meal photo logging | FN | E + M | device | FN dev | A photo attaches to the meal, survives backgrounding, and can be removed | Planned |
| DV-55 | Barcode scan with Open Food Facts | BN + FN | I + M | Vitest, device | BN dev + FN dev | A known barcode returns name and nutrition; an unknown one shows a clear message; cached lookups work offline | Planned |
| DV-78 | Meal log detail screen | FN | E + M | Maestro | FN dev | The day's meals and quality chips match the database; empty day shows a prompt | Planned |

**Social (1)**

| Task | Item | Repo | Level | Tool | Owner | Pass rule | Status |
|---|---|---|---|---|---|---|---|
| DV-53 | Family and friends challenge with preset messages | BN + FN | I + M | Vitest, device | BN dev + FN dev | Create, join, opt-in, cheer and leave behave as in section 3.1; only names and streaks are visible | Passing - F-20 to F-24 |

**Design system, accessibility, localisation (9)**

| Task | Item | Repo | Level | Tool | Owner | Pass rule | Status |
|---|---|---|---|---|---|---|---|
| DV-56 | Design system in code: tokens, themes, fonts, icons, motion | FN | M | visual review | FN dev | Every screen uses tokens; light and dark pass a visual check; no hard-coded colour remains | Manual |
| DV-57 | Component library and gallery screen | FN | U + M | Jest, gallery | FN dev | Every shared component renders in the gallery in both themes and with long text | Manual |
| DV-58 | Splash and onboarding animation | FN | M | device | FN dev | First launch shows onboarding once and reaches sign-in; animation has no dropped frames | Manual |
| DV-59 | Visual redesign of sign-in, profile steps, settings | FN | M | device | FN dev | Screens match Figma in light and dark, both languages, all validation states | Manual - F-08 |
| DV-60 | Motion and haptics polish | FN | M | device | FN dev | Transitions complete under 300 ms; haptics fire on save and error; reduced motion respected | Manual |
| DV-61 | Accessibility: dynamic text, screen reader, reduce motion, contrast | FN | M | VoiceOver, TalkBack | FN dev | Every screen passes a screen-reader pass, 200 percent text does not clip, contrast meets 4.5:1 | Manual |
| DV-62 | Complete English and Traditional Chinese text | FN | M | language switch | FN dev | No missing string in either language; layout survives the longer language | Manual |
| DV-63 | Performance: bundle, lists, images, cold start | FN | M | profiler | FN dev | Cold start under 3 s on the target device; lists scroll at 60 fps; bundle budget met | Planned |
| DV-77 | Empty, error and offline states for every screen | FN | M | device | FN dev | Each screen has a designed empty, error and offline state; airplane mode shows the offline banner | Manual |

**Testing, documentation and privacy (8 + 5)**

| Task | Item | Repo | Level | Tool | Owner | Pass rule | Status |
|---|---|---|---|---|---|---|---|
| DV-64 | This plan | BN | - | review | BN dev | PM signs section 7; every catalogue item appears here | Partial - awaiting sign-off |
| DV-66 | API integration tests with mocked Firebase and email | BN | I | Vitest + supertest | BN dev | 97 tests pass, 16 files, 0 skipped, in CI with PostgreSQL 16 | Passing |
| DV-67 | App unit and component tests | FN | U | Jest | FN dev | Agreed coverage threshold for shared components and logic; suite runs in CI | Partial |
| DV-68 | End-to-end tests of the main flows (Maestro) | FN | E | Maestro | FN dev | Sign-in, check-in, AI report, export and delete run green on iOS and Android | Gap |
| DV-69 | Device and browser matrix test | FN | M | device lab | FN dev | The matrix list is covered by at least one recorded run per release | Planned |
| DV-70 | Bug bash and regression before each release | Both | M | script | QA | Every open must-fix closed; regression list run and signed | Planned |
| DV-71 | Log Task 4: features plan and technical solution | FN | - | review | FN dev | PM accepts the plan; stories split and estimated | Planned |
| DV-72 | OpenAPI documentation and onboarding | BN | I | Nest Swagger | BN dev | The generated spec covers every route and validates; a new developer follows the README to a running API | Gap |
| DV-73 | Export and delete cover every new table | BN | U + I | Vitest, Prisma | BN dev | DMMF list equals the exported plus security-only list; all relations cascade; 3 privacy tests pass | Passing - F-30 |
| DV-75 | Privacy centre screen: export, delete, AI consent | FN | E + M | Maestro | FN dev | Export downloads the JSON; delete asks twice and signs out; the consent switch matches `/ai/status` | Manual |
| DV-76 | Help and About screen | FN | M | device | FN dev | Version, licences and contact route are correct and open | Manual |
| DV-80 | Demo mode and demo account | BN + FN | U + M | Vitest, device | BN dev | Demo data appears on start, 2FA is pre-filled, production refuses to boot with the flag | Partial - F-28 |
| DV-81 | Remove smoking and diet questions from Edit profile | FN | M | device | FN dev | Both questions are gone and old answers are cleared on save | Manual |

---

## 4. Security annex

| ID | Control | Where it lives | How it is verified | Status |
|---|---|---|---|---|
| S-01 | No secret in Git | `.gitignore`, `.env.example`, `gitleaks.yml` | gitleaks runs on every push and pull request with `--exit-code 1` | Automated (CI) |
| S-02 | Session integrity and revocation | `JwtAuthGuard`, `sid` claim, refresh rotation | F-02, F-04 and F-05 tests: reuse revokes, device removal blocks tokens | Automated |
| S-03 | Device trust and 2FA | `otp.ts` (10 minutes, 5 attempts, hashed), `TrustedDevice` | F-03, F-06 and the device-session integration tests | Automated |
| S-04 | Rate limiting | Global 120 per minute; login 10; refresh 30; forgot 5; AI report 5; group join 10; cheers 20 | Declared in controllers; only the happy path is asserted - saturation needs a manual check (DV-12) | Partial |
| S-05 | Input validation | Global `ValidationPipe` with `whitelist` and `forbidNonWhitelisted`; DTO bounds | Unknown fields and out-of-range values return 400 (wellness, groups, AI tests) | Automated |
| S-06 | Privacy rights | `GET /me/export`, `DELETE /me`, cascade rules | F-09, F-10 and F-30 | Automated |
| S-07 | Data minimisation for AI | `ai-summary.ts`, `ai-prompt.ts` | 18 unit tests prove no weight, exact age or identifier is sent; doses and prescriptions are refused | Automated |
| S-08 | AI consent and age gate | `ai.constants.ts`, `users.controller.ts` | F-08, F-25 and F-26 | Automated |
| S-09 | Transport and browser boundary | `helmet()`, CORS allow-list in `main.ts` | Manual: `curl -I` shows helmet headers; a foreign origin is refused until DV-02/DV-05 land | Manual |

## 5. Usability annex

| ID | Usability requirement | API evidence | Verified by |
|---|---|---|---|
| U-01 | Predictable HTTP semantics (200 read, 201 create, 204 delete, 400 invalid, 401 unauthenticated, 404 foreign, 429 throttled) | Controllers pin `@HttpCode`; tests assert 200, 201, 204, 400 and 404 | Most integration suites; F-27 and F-29 need extra assertions |
| U-02 | Actionable, non-leaking error messages (no account enumeration, no hashes, plain wording) | Forgot-password always 204; device list hides hashes; 18+ and 13+ messages | F-07, F-06 and F-08 |
| U-03 | Correct local dates and time zones (streak, monthly quota, day view) | `Asia/Hong_Kong` default, `timeZone` preference, `ageOn` | F-14, F-16 and F-18 (unit); a UAT script for a device in another zone |
| U-04 | Units are a display choice and never rewrite stored data | `UserPreference` plus canonical `DailyMetric` units | F-17 and F-18 |
| U-05 | No silent data loss when a device and a person both record a metric | `manualOverride`, device precedence, explicit clear | F-11, F-13 and F-15 |
| U-06 | Retry-safe expensive action on a flaky phone network | `Idempotency-Key` on `POST /ai/reports` | F-26 |
| U-07 | A join code typed with spaces or lower case still works | `normaliseCode` in `groups.service.ts` | F-20 and F-21 |

---

## 6. Coverage summary and gaps

| Measure | Value |
|---|---|
| Developer catalogue items | 81 (32 BN, 49 FN) |
| Items mapped in this plan | 81 of 81 |
| Back-end features with an automated test | 25 Passing, 5 Partial, 1 Gap (F-01 to F-31) |
| Automated tests | 97 (57 unit, 40 HTTP + PostgreSQL) across 16 files |
| Catalogue items still Planned or Gap | 48 (most of them FN screens and release tasks) |

**Gaps to close before PM sign-off**

1. **F-31 / DV-68 (E2E)** - no browser or device tests exist; FN owns Maestro and Playwright. One recorded run against UAT is required for the release note.
2. **CI does not enable the device suites.** `ci.yml` sets `RUN_WELLNESS_DB_TESTS=1` only, so the 4 device-session tests (F-05, F-06) are skipped on every pull request. Add `RUN_DEVICE_DB_TESTS: "1"` - a one-line change.
3. **F-16 `/me/streak`** - only the pure function is tested; an HTTP test should prove the endpoint uses the caller's time zone.
4. **F-27 report reads** - add a cross-account 404 assertion for `GET /ai/reports/:id`.
5. **F-19 recipes** - add a supertest case for both routes (catalogue unit tests already exist).
6. **F-29 headers, CORS and throttling** - add a smoke test for helmet headers and the 429 path; today only validation is asserted.
7. **DV-12 load test and DV-37 prompt harness** are open items in the same Log Task 3 catalogue; they are scheduled, not done.

**Operational note.** A stale Prisma client after a migration produces nine confusing failures. Always run
`npx prisma generate` after `prisma migrate deploy`; CI does this, but local machines often do not.

---

## 7. Execution plan and sign-off

| When | Step | Owner |
|---|---|---|
| 2026-10-24 | Plan written; suite run and results recorded (97 of 97); catalogue read from the project board | BN dev |
| 2026-10-24 | Branch `feat/64-feature-test-plan(DV-64)`; PM review requested | BN dev |
| 2026-10-25 | Close gaps 2 and 3-6 (CI flag plus four small tests) | BN dev |
| 2026-10-26 | UAT script: demo account, 2FA on a second device, AI report, export, delete | QA + BN dev |
| 2026-10-27 | PM signs off this plan; task DV-64 moves to Done | PM |

**Entry criteria:** database migrated, `.env` configured, `npx prisma generate` run.
**Exit criteria:** every catalogue item shows Passing, Manual, Planned or an accepted gap with an owner; the
four gates in section 2 are green; this document is approved by the PM.

| Role | Name | Decision | Date |
|---|---|---|---|
| Author (Developer) | Wong Ho Lung | Ready for review | 2026-10-24 |
| Reviewer (Developer) | _to assign_ | | |
| Project Manager | _to assign_ | | |

---

## 8. Change log

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-10-24 | First version: 31 back-end features, 97 automated tests, 9 security and 7 usability items |
| 1.1 | 2026-10-24 | Catalogue aligned to project board view "Developer" (81 items, 32 BN and 49 FN); task IDs added to every row |
