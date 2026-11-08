# LiveWellTogether – Back end (BN) and database

NestJS API with PostgreSQL (in Docker) for the LiveWellTogether app, Group 4, KV6014.
The app itself is in the front-end repository: `LiveWellTogether-FN-AY2627-GP4`.

What the API does today:

- Checks Firebase sign-in tokens, then gives our own JWT access token and a rotating refresh token
- Email code (2FA) through Gmail SMTP on a new device (phone: stays trusted, web: 30 days)
- Forgot password email with a link to the change-password page
- Profile, daily step summaries, JSON export and account deletion

**The database must run in Docker.** Everybody uses the same Postgres version and settings, so "it works on my PC" problems do not happen.

---

## 1. Install these first (once)

| Tool | Why | Check |
|---|---|---|
| [Git](https://git-scm.com/downloads) | get and share code | `git --version` |
| [Node.js 24](https://nodejs.org) (or nvm-windows, then `nvm install 24` and `nvm use 24`) | run the API | `node -v` shows v24 |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | run the database | `docker --version`, and Docker Desktop must be open |
| [GitHub CLI](https://cli.github.com) (optional) | open pull requests | `gh --version` |

Windows tip: use **PowerShell** or **Git Bash**. In the old Command Prompt, change drive with `cd /d D:\path` (plain `cd` does not change drive).

## 2. Get the code

```bash
git clone https://github.com/LiveWellTogether/LiveWellTogether-BN-AY2627-GP4.git
cd LiveWellTogether-BN-AY2627-GP4
npm install
```

(With GitHub CLI: `gh repo clone LiveWellTogether/LiveWellTogether-BN-AY2627-GP4`.)

## 3. Start the database (Docker)

Open Docker Desktop, wait until it says it is running, then:

```bash
docker compose up -d db
docker ps
```

You should see `livewell-db` with status `healthy`. The database is now on `localhost:5432` (user `livewell`, database `livewell`).

Useful commands:

```bash
docker compose stop db          # stop, data is kept
docker compose up -d db         # start again
docker compose down -v          # DELETE the database and all its data (start fresh)
docker exec -it livewell-db psql -U livewell -d livewell   # open a SQL prompt (\dt lists tables, \q quits)
```

## 4. Settings file (`.env`)

The real settings are **never** committed to Git. Copy the example and fill it in:

```bash
cp .env.example .env        # PowerShell: Copy-Item .env.example .env
```

| Variable | What to put | Where to get it |
|---|---|---|
| `DATABASE_URL` | keep the default (matches the Docker database) | already filled |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | two long random texts | run `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` twice |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Gmail SMTP: host `smtp.gmail.com`, port `465`, secure `true`, a Gmail **App Password** | Ask the Project Manager, or use your own Gmail (turn on 2-Step Verification, then create an App Password) |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Firebase service account | Firebase console > Project settings > Service accounts > Generate new private key. Keep the key in quotes with `\n` for line breaks |
| `APP_WEB_URL` | `http://localhost:8081` | already filled |
| `MAIL_DRY_RUN` | `true` on your own computer: codes and links are printed in the terminal, no email is sent | optional, add it yourself |
| `DEMO_MODE` | `true` on your own computer only: demo account with example data (see "Demo account" below) | optional, add it yourself; **never** on UAT or production |
| `DEEPSEEK_API_KEY` | DeepSeek API key for the AI health report. Without it the AI report says the service is unavailable; everything else works | Ask the Project Manager. **Never** paste it in chat, Git or screenshots |
| `DEEPSEEK_MODEL` | `deepseek-flash` | already filled |
| `AI_MONTHLY_BUDGET_USD` | Stop all AI reports for the rest of the month when the estimated DeepSeek cost reaches this (US$) | already filled (`5`) |
| `AI_ALERT_EMAIL` | Email that gets one alert a month when AI spending passes 80% of the budget | optional; the team or PM email |

Rules for secrets:

- Never put `.env`, the service account file or any password in Git, in screenshots or in chat groups.
- If a secret was shared by mistake, tell the Project Manager so it can be replaced.
- Port 587 is blocked on some networks. Use 465 with `SMTP_SECURE=true`.

On the server, production values come from the host environment (`.env.production`, loaded by the
production compose file), never from a committed file. `src/config/production-settings.ts` refuses to
start when a required value is missing or still looks like an example, so a half-filled deploy fails at
boot instead of at the first sign-in. Copy `.env.production.example` and follow
[`docs/deploy/production-checklist.md`](docs/deploy/production-checklist.md).

**No emails while developing:** add `MAIL_DRY_RUN=true` to `.env`. The 2FA code and the reset link are then printed in the terminal instead of being sent.

## 5. Create the tables

```bash
npx prisma generate
npx prisma migrate deploy
```

`prisma generate` builds the database client (run it again after every `npm install`). `migrate deploy` creates all tables from the files in `prisma/migrations`.

When you change `prisma/schema.prisma`:

```bash
npx prisma migrate dev --name short_description_of_change
```

Commit the new folder in `prisma/migrations` together with the schema change. To look at the data in a browser: `npx prisma studio`.

## 6. Run the API

```bash
npx nest build
node dist/main.js
```

When you see `Nest application successfully started`, open <http://localhost:3000>. It shows `Hello World!`.
Stop it with `Ctrl+C`. After changing code, build and start again.

Then start the front end (see the FN repository README). The web app calls this API at `http://localhost:3000`.

### Demo account (your own computer only)

Use this for demos, screenshots and testing. No sign-up and no email are needed.

| | |
|---|---|
| Email | `demo@example.com` |
| Password | `Demo2026!` |
| 2FA code | filled in by the app |

**Set up (once):**

1. Open `.env` in the BN folder and add these two lines at the end:

   ```
   DEMO_MODE=true
   MAIL_DRY_RUN=true
   ```

2. Start the API (`npx nest build`, then `node dist/main.js`). You should see `DEMO_MODE is on (this computer only)`.
3. Start the web app (FN README) and log in with the demo account. The 2FA code is already filled in: press **Verify**.

**What you get** every time the API starts:

- "Alex": profile and 14 days of steps, sleep, water, meals, mood, energy and weight. Today is only half done (no dinner, sleep or weight), so you can show the check-in live.
- Two example friends, **Sam** (9-day streak) and **Mia** (4-day streak), and a **Family** group with code `FAMSAM` (Explore > Together).
- AI consent and one **example** AI report (labelled as an example, not written by the AI), so Explore > AI reports is not empty. The demo account has **no monthly AI limit**; with `DEEPSEEK_API_KEY` set, a live report takes about 5 seconds and costs about US$0.001.

**Good to know:**

- Restarting the API resets the demo data to the start. Anything you entered during a demo is replaced.
- Only the demo account and the two example friends change. Other accounts still get the 2FA code by email (or in the terminal with `MAIL_DRY_RUN=true`).
- The API refuses to start with `DEMO_MODE=true` and `NODE_ENV=production`. **Never** add `DEMO_MODE` on the UAT or production server.
- If the log says "no Firebase account for demo@example.com", the demo account was removed from Firebase. Sign it up once in the app with the email and password above, then restart the API.

## 7. Check your work

```bash
npm test            # unit and HTTP integration tests (requires the migrated PostgreSQL database)
npx oxlint src/     # lint
npx nest build      # must build without errors
```

The integration tests use fake Firebase and mail services, but exercise the real HTTP routes and PostgreSQL-backed Prisma service. Start the local database and run `npx prisma migrate deploy` before running tests. CI provisions PostgreSQL 16 and applies migrations automatically.

All three must pass before you open a pull request.

New to the project? [`docs/developer-guide.md`](docs/developer-guide.md) is the 30-minute path through
everything above, plus a map of the code, the request lifecycle and the first-day problems worth
knowing.

The API document is generated from the code: `npm run openapi` writes
[`docs/openapi.json`](docs/openapi.json) from the controllers and DTOs. Commit it with any change to a
route or a request body - CI regenerates it and fails when the committed copy is stale. There is no
Swagger page on the server (production is public and there is no staging environment to hide one in),
so the file is what you import into Postman or Insomnia, or open in a JSON viewer.

The AI prompt has its own harness: `npm run eval:ai` runs 30 made-up profiles (normal, extreme, missing
data, child-age edge and very low intake) with a mocked model, writes `reports/ai-eval.md` and fails when
the JSON shape, item count, length, language or banned wording breaks. CI runs it after the tests, so a
prompt change that breaks the contract turns the pull request red.

## 8. Endpoints

Daily wellness additions (DV-22/24/26/28): authenticated `GET /health/day?date=YYYY-MM-DD`, `PUT /health/metrics`, `GET /me/preferences`, `PUT /me/preferences`. DailyMetric values use canonical units (count, min, h, ml, kg, category/rating). The metric request contains `date`, `source: manual|device`, `metrics: [{type, value}]` and optional `overrideDevice`. Device values take precedence; manual replacement requires explicit override. Later device uploads preserve that override. Dates, values and account ownership are validated. Preferences affect display only.

Apply the additive migration with `npx prisma migrate deploy` and regenerate with `npx prisma generate` (stop the API first if Windows locks the engine DLL). The old daily upload endpoint remains compatible. Export includes metrics and preferences; deleting a user cascades to both tables.

The score engine is `prototype-v1`: activity 40, hydration 20, nutrition 20, sleep/mood 20; missing components are reweighted. Its constants are provisional product settings documented in `src/health/score.ts`, not clinical guidance. `/health/day` returns the current score, component contributions and yesterday's changes.

To run the opt-in local PostgreSQL/HTTP wellness tests, set `$env:RUN_WELLNESS_DB_TESTS='1'`, run `npx vitest run src/health/wellness.integration.spec.ts`, then `Remove-Item Env:RUN_WELLNESS_DB_TESTS`. Tests create and clean up isolated fixture users only.

Sign-in errors return `{ code, message }`; `message` follows `Accept-Language` (`zh-Hant` for Chinese,
English otherwise) and `code` is stable for the app to switch on. A Google sign-in and an email sign-in
with the same verified address are one account: the existing row is reused and its Firebase uid updated.
Deleting an account removes the Firebase user first, then every database row.

| Method and path | Needs sign-in | Purpose |
|---|---|---|
| `POST /auth/session` | no (Firebase token in body) | start a session; returns tokens or a 2FA challenge |
| `POST /auth/2fa/verify` | no | check the emailed code, returns tokens |
| `POST /auth/refresh` | no (refresh token in body) | new tokens (old refresh token stops working) |
| `POST /auth/logout`, `POST /auth/logout-all` | token for logout-all | sign out |
| `GET /auth/devices` | access token | list this account's unexpired trusted devices; marks the current device |
| `DELETE /auth/devices/:id` | access token | remove an owned trusted device and revoke its sessions and pending 2FA codes |
| `POST /auth/forgot-password` | no | sends the reset email; always answers 204 |

Access tokens are tied to a database session (`sid`). Removing a device or signing out everywhere invalidates its access and refresh tokens immediately. Tokens issued by older API versions without `sid` require a refresh or a new sign-in. Device labels now include browser major version and OS, or native OS/model. The labels survive 2FA and are refreshed at sign-in; current web records are also enriched when listed. Unknown clients fall back to generic labels. Raw user agents, location and last-seen time are not stored. Labels are descriptive only; trust still uses the hashed device ID.

Device-management integration tests use isolated fixture users in the local PostgreSQL database, with Firebase and mail mocked. With Docker DB running and `.env` configured, run in PowerShell:

```powershell
$env:RUN_DEVICE_DB_TESTS='1'
npx vitest run src/auth/device-sessions.integration.spec.ts
Remove-Item Env:RUN_DEVICE_DB_TESTS
```

Only the fixture users are removed after the tests. Ordinary `npm test` skips these database tests.
| `GET /me`, `PUT /me/profile`, `GET /me/export`, `DELETE /me` | yes | profile, privacy centre |
| `PUT /health/daily`, `GET /health/daily` | yes | upload and list daily steps |
| `GET /health/summary?range=week\|month` | yes | step total, daily average and best day for the range |
| `GET /health/live`, `GET /health/ready` | no | uptime checks: process up, and database reachable |

`GET /health/summary` ends today in the user time zone and returns `range`, `from`, `to`, `days`,
`daysRecorded`, `totalSteps`, `dailyAverage` (total divided by the number of days in the range),
`bestDay` and the per-day `series`. It reads both the metrics table and the legacy daily rows, so an
older account gets the same answer. `range` accepts only `week` (7 days) or `month` (30 days).

Family care links two people who look out for each other. `POST /care/invites { share }` returns a
6-character code valid for 48 hours (up to 3 open codes); the other person sends
`POST /care/accept { code, share }`. `share` is required on both sides: it is each person's consent to
show their check-in status and streak to the other, and `PUT /care/links/:id/share { share }` changes it
at any time. `GET /care` lists open codes and links; a link shows the partner's display name and, only
if they share, `checkedInToday` and `streak` - never health values. `POST /care/links/:id/cheers`
takes a preset message (5 a day per link) and `DELETE /care/links/:id` ends the link for both. Up to
5 links per person; everything is exported and deleted with the account.

AI health reports (DV-34..42) are `GET /ai/status`, `POST /ai/consent`, `DELETE /ai/consent`,
`POST /ai/reports`, `GET /ai/reports` and `GET /ai/reports/:id`; all need an access token, and every
one of them needs consent to the current text version and an age of 18 or over. `POST /ai/reports`
takes `{ language: "en" | "zh-Hant", confirmFewDays?: boolean }`.

A press that would ask the AI the same question as an earlier report - same seven-day period, same
numbers - returns that earlier report with `reused: true` and spends no quota credit (DV-42). Data
that changed spends one credit and returns `reused: false`, so `reused` means "this answer cost you
nothing". The language is **not** part of the question: switching the app language shows the report
that already exists, written in the language it was made in, and `language` in the response says
which one that is, so the app can label it. Because the period is part of the question, the same
numbers asked about a later week count as a new analysis. Also send an `Idempotency-Key` header
(8 to 64 letters, digits or dashes) with each press: a retried request with the same key returns the
same report instead of spending a second credit (DV-40).

Every route, its request body and whether it needs a token is also in the generated document
[`docs/openapi.json`](docs/openapi.json) - run `npm run openapi` after changing a route or a DTO (see
§7).

## 9. How we work with Git

We have two long-lived branches: `uat` (testing) and `main` (production). Both always work. **Nobody commits directly to `uat` or `main`.** Every change goes through a feature branch and a pull request. (GitHub does not enforce this on our free plan yet, so we keep to it by agreement. Emergency exceptions need a reason written in the pull request.)

### Release flow and environments

```
feature branch  ->  pull request  ->  CI  ->  merge to uat  ->  UAT testing  ->  pull request  ->  merge to main
                    (1 review)      (lint, build, tests)       (deploys to UAT)   (UAT sign-off)   (deploys to production)
```

| Environment | Branch | Where it runs | Data |
|---|---|---|---|
| Local | your feature branch | your computer, Docker database | test data |
| UAT (staging) | `uat` | Azure (student account): one back-end server and one PostgreSQL database. Address to be added | synthetic test data only, its own `.env`, its own Firebase project |
| Production | `main` | private server: Docker Compose (API, PostgreSQL, HTTPS proxy) | real user data |

The database is **PostgreSQL 16** in every environment.

Backups (planned, to be confirmed by the Developers in DV-03): a nightly database dump is encrypted before upload and sent to Azure Storage. One storage account holds two containers, `prod` and `uat`. Each environment gets its own upload key that can write to its own container only, cannot delete, and cannot read the other container. Keep old versions for a fixed time and test a restore every month. A restore must replay account deletions made since the backup.

Rules:

- Merging into `uat` needs: CI passes and 1 review. Merging `uat` into `main` needs: the UAT checks done, the approver named in the pull request, CI passes and 1 review
- Never copy real user data into UAT. Never use production secrets in UAT
- Urgent bug in production: branch from `main`, pull request into `main`, then merge `main` back into `uat` so they do not drift apart
- Automatic deployment is planned (DV-04). Until it exists, the Developers deploy by hand after each merge

### Start a task

1. Pick an issue from the GitHub Project board and assign it to yourself.
2. Update `uat` and make a new branch from it:

```bash
git switch uat
git pull
git switch -c feat/12-health-summary-endpoint
```

### Branch names

Format: `type/issue-number-short-description`

- `type` is one of: `feat` (new feature), `fix` (bug fix), `docs` (documentation), `test` (tests), `refactor` (cleaner code, same behaviour), `chore` (tools, setup, CI)
- Lowercase letters, numbers and hyphens only. No spaces, capitals or underscores
- Short: 3 to 5 words after the number

Good: `feat/12-health-summary-endpoint`, `fix/6-reset-password-warning`, `docs/20-readme-setup-guide`
Bad: `Pui Man new stuff`, `feature_branch`, `fix`, `test123`

Wrong name? Rename it before you push:

```bash
git branch -m old-name feat/12-health-summary-endpoint
```

If it is already pushed: `git push origin feat/new-name`, then `git push origin --delete old-name`.

### Commit

Small commits with a message in the form `type: what changed` (present tense):

```bash
git add path/to/changed-files
git commit -m "feat: add weekly step summary endpoint"
```

Check `git status` before committing. Never add `.env` or other secret files (they are ignored; if one shows up, stop and ask).

### Push and pull request

```bash
git push -u origin feat/12-health-summary-endpoint
gh pr create --base uat --title "feat: add weekly step summary endpoint" --body "Closes #12"
```

(Or use the green **Compare & pull request** button on GitHub. Check that the base branch says `uat`.) In the pull request:

- Write what you changed and how to test it. `Closes #12` links the issue (GitHub closes it only when the change reaches the default branch, so close it by hand after the merge into `uat` if needed)
- Ask at least one teammate to review. Fix their comments with new commits on the same branch
- Merge with **Merge pull request** only after the checks pass and someone approved
- Then delete the branch (GitHub offers a button) and update your own copy: `git switch uat`, `git pull`, `git branch -d feat/12-health-summary-endpoint`

### Release to production

When the team has tested `uat` and agrees it is ready:

```bash
gh pr create --base main --head uat --title "release: week 3 features" --body "UAT done by <name> on <date>. Checked: ..."
```

One teammate reviews and approves. After the merge, update your copy: `git switch main`, `git pull`.

### Keep your branch up to date

```bash
git fetch origin
git rebase origin/uat       # or: git merge origin/uat
```

If Git reports a conflict, open the files, keep the right lines, remove the `<<<<<<<` markers, then `git add` the files and `git rebase --continue`.

## 10. Problems and fixes

| Problem | Fix |
|---|---|
| `EADDRINUSE: address already in use :::3000` | An old API is still running. Close that terminal, or stop the process that uses port 3000 |
| `Can't reach database server` | Docker Desktop is closed or `docker compose up -d db` was not run. Check `docker ps` |
| Port 5432 already in use | Another Postgres is running on your PC. Stop it, or change the port in `docker-compose.yml` and in `DATABASE_URL` |
| `Cannot find module '.prisma/client'` | Run `npx prisma generate` |
| Emails are not sent | Check the SMTP values and port 465; or set `MAIL_DRY_RUN=true` and read the code in the terminal |
| 2FA code never arrives | Check the spam folder; the code is valid 10 minutes; use **Send a new code** in the app |
| `429 Too Many Requests` | Rate limit. Wait one minute |
| `cd` does not change drive in Command Prompt | Use `cd /d D:\path` |
| Everything is broken after pulling | `npm install`, `npx prisma generate`, `npx prisma migrate deploy`, build again |

## 11. Running on the production server

The server runs three containers: the API, PostgreSQL and a Caddy reverse proxy. The database has no
published port, so it is only reachable from the API container.

```bash
cp .env.example .env.production     # fill it in; never commit it
docker compose --env-file .env.production -f deploy/docker-compose.prod.yml up -d --build
docker compose --env-file .env.production -f deploy/docker-compose.prod.yml run --rm api npx prisma migrate deploy
```

The full first-time setup, restart, update and rollback steps are in
[`docs/deploy/server-runbook.md`](docs/deploy/server-runbook.md). HTTPS, the domain and HSTS are in
[`docs/deploy/https.md`](docs/deploy/https.md).
