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

Rules for secrets:

- Never put `.env`, the service account file or any password in Git, in screenshots or in chat groups.
- If a secret was shared by mistake, tell the Project Manager so it can be replaced.
- Port 587 is blocked on some networks. Use 465 with `SMTP_SECURE=true`.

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

## 7. Check your work

```bash
npm test            # unit tests
npx oxlint src/     # lint
npx nest build      # must build without errors
```

All three must pass before you open a pull request.

## 8. Endpoints

| Method and path | Needs sign-in | Purpose |
|---|---|---|
| `POST /auth/session` | no (Firebase token in body) | start a session; returns tokens or a 2FA challenge |
| `POST /auth/2fa/verify` | no | check the emailed code, returns tokens |
| `POST /auth/refresh` | no (refresh token in body) | new tokens (old refresh token stops working) |
| `POST /auth/logout`, `POST /auth/logout-all` | token for logout-all | sign out |
| `POST /auth/forgot-password` | no | sends the reset email; always answers 204 |
| `GET /me`, `PUT /me/profile`, `GET /me/export`, `DELETE /me` | yes | profile, privacy centre |
| `PUT /health/daily`, `GET /health/daily` | yes | upload and list daily steps |

## 9. How we work with Git

`main` always works. **Nobody commits directly to `main`.** Every change goes through a branch and a pull request.

### Start a task

1. Pick an issue from the GitHub Project board and assign it to yourself.
2. Update `main` and make a new branch from it:

```bash
git switch main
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
gh pr create --base main --title "feat: add weekly step summary endpoint" --body "Closes #12"
```

(Or use the green **Compare & pull request** button on GitHub.) In the pull request:

- Write what you changed and how to test it. `Closes #12` links the issue and closes it when merged
- Ask at least one teammate to review. Fix their comments with new commits on the same branch
- Merge with **Merge pull request** only after the checks pass and someone approved
- Then delete the branch (GitHub offers a button) and update your own copy: `git switch main`, `git pull`, `git branch -d feat/12-health-summary-endpoint`

### Keep your branch up to date

```bash
git fetch origin
git rebase origin/main      # or: git merge origin/main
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
