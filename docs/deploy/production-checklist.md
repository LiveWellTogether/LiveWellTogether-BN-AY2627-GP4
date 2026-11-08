# Production settings checklist (DV-05)

Use this before the staging copy is shown to the PM. Every box must be ticked with evidence (a command
output or a screenshot stored with the release evidence).

## 1. Host and database

- [ ] Host chosen and recorded (private VPS, Ubuntu 24.04) - see DV-01 runbook
- [ ] PostgreSQL decision recorded: compose-managed `postgres:16-alpine` on the same host, no managed service
- [ ] `docker compose ... ps` shows api, db and proxy healthy
- [ ] Port 5432 answers nothing from the internet (`ss -lntp` on the host, plus a scan from another machine)

## 2. Secrets

- [ ] `.env.production` exists only on the server, mode `600`, owner `root` or the deploy user
- [ ] `git ls-files | findstr .env` shows only `.env.example` and `.env.production.example`
- [ ] `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` are different, random, at least 32 characters
- [ ] gitleaks CI is green on the branch that deploys
- [ ] **Rotate the Firebase service account key** (the old one was shared in chat while developing):
      Firebase console > Project settings > Service accounts > delete the old key > generate a new one >
      update `FIREBASE_PRIVATE_KEY` > restart the API > confirm sign-in still works
- [ ] **Rotate the Gmail App Password** the same way: Google Account > Security > App passwords > revoke
      the old one > create a new one > update `SMTP_PASSWORD` > send one test email
- [ ] No secret appears in a screenshot, a chat message or a CI log

## 3. Runtime settings

- [ ] `NODE_ENV=production`
- [ ] `MAIL_DRY_RUN` is not set (the boot check refuses `true`)
- [ ] `DEMO_MODE` is not set (the boot check refuses `true`)
- [ ] `CORS_ORIGINS` lists only the real web address, over `https`
- [ ] `APP_WEB_URL` uses `https`
- [ ] The API refuses to boot when a required value is missing: temporarily unset one, restart, read the
      error, put it back. The list comes from `src/config/production-settings.ts`

## 4. Backups, retention and monitoring

- [ ] Nightly database dump scheduled and uploaded off the server (DV-03)
- [ ] Restore drill done once and recorded
- [ ] Retention periods written into the security specification: account data until deletion, backups 30
      days, logs 30 days without personal data
- [ ] Uptime check on `https://api.<domain>/` (DV-06)
- [ ] Error tracking on, and the log line for a failed request holds no email, token or health value

## 5. Staging proof

- [ ] A staging copy runs with staging values (own Firebase project, own database, `DEMO_MODE` off)
- [ ] `curl -sI https://api.<domain>/` shows 200 and `strict-transport-security`
- [ ] One sign-in, one check-in and one AI report succeed on staging
- [ ] SSL Labs grade A recorded (DV-02)

When all boxes are ticked, paste the evidence links into the DV-05 issue and ask the PM to close it.
