# Monitoring and logging (DV-06)

## 1. Health endpoints

Both are public, hold no personal data, and are excluded from the app's sign-in guard.

| Endpoint | Answers | Use |
|---|---|---|
| `GET /health/live` | `200 {status:"ok", uptimeSeconds, version}` | is the process up (Docker healthcheck, restart decisions) |
| `GET /health/ready` | `200 {status:"ok", database:"up", latencyMs}`, or `503 {status:"unavailable", database:"down"}` | can the API serve requests (uptime monitor) |

```bash
curl -fsS https://api.<domain>/health/live
curl -fsS https://api.<domain>/health/ready
```

`ready` runs `SELECT 1`; it does not read any user data.

## 2. Uptime check and alert

`.github/workflows/uptime.yml` runs every 3 hours on the default branch (about 240 Actions minutes a month;
every 10 minutes would use about 4,300 and exhaust the free 2,000, stopping CI and deploys). For faster
alerts use a free external monitor such as UptimeRobot on the same `/health/ready` URL:

1. `curl` to `https://${{ vars.API_DOMAIN }}/health/ready` with a 15-second limit.
2. On failure it opens a GitHub issue titled `API down: <url>` (or comments on the open one), which
   notifies the repository watchers.
3. If the repository secret `ALERT_WEBHOOK_URL` is set, it also POSTs a short JSON message there
   (Slack or Teams incoming webhook).

The workflow uses the `production` environment, so it reads the same `API_DOMAIN` variable as the deploy.

To prove the alert works: stop the API on the server (`docker compose ... stop api`), wait for the next
run, confirm the issue appears, then start it again and close the issue.

## 3. Error tracking

`src/monitoring/exception.filter.ts` catches every failed request:

- 4xx: one warning line with method, path and status only. The message is not logged, because validation
  messages can echo an email or a code.
- 5xx: an error line (scrubbed) plus a report through `ErrorReporter`.

`ErrorReporter` has two implementations:

- `LogErrorReporter` (always on): one JSON line per server error on stderr.
- `SentryErrorReporter`: used when `SENTRY_DSN` is set. It posts the event to the Sentry store endpoint
  without adding the SDK. The message and stack are scrubbed before they leave the process, and events
  are capped at 20 per minute so a broken service cannot flood the tracker.

Set up Sentry:

1. Create a free project at <https://sentry.io> (platform: Node.js).
2. Copy the DSN (`https://<key>@o<org>.ingest.sentry.io/<project>`).
3. Put it in `.env.production` as `SENTRY_DSN=...` and restart the API.
4. Trigger one error (for example request a route that throws) and confirm the event appears in Sentry
   with `service: livewell-api` and no email, token or health value in the message.

Without a DSN the API still logs every server error; nothing else changes.

## 4. Log rotation

`deploy/docker-compose.prod.yml` gives every service `json-file` logging with `max-size: 10m` and
`max-file: 3`, so the disk cannot fill with logs. Docker keeps at most 30 MB per container.

## 5. No personal data in logs

- `SafeLogger` (installed in `main.ts`) scrubs every Nest log line: email addresses become `[email]`,
  JWTs and bearer tokens become `[token]`, and `password`, `token`, `otp`, `code` and `secret` values
  become `[redacted]`.
- The exception filter never logs request bodies or headers, only method, path, status and a request id.
- The mail service never logs the recipient; in dry-run it prints the body (the code or link) only
  outside production, and production refuses `MAIL_DRY_RUN` at boot.
- Health values are never logged: the readiness endpoint returns only status, database state and latency.

Review once per release:

```bash
docker compose --env-file .env.production -f deploy/docker-compose.prod.yml logs --since 24h api \
  | grep -E '@|eyJ|Bearer|password|otp|code=' || echo "no personal data found"
```

A hit means a new log line bypassed `SafeLogger`; fix it before the release.
