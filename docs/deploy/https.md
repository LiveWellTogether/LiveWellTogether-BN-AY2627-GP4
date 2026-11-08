# HTTPS, domain and HSTS (DV-02)

The API is reached only through Caddy, which gets and renews a Let's Encrypt certificate automatically.
No certificate file is stored in the repository or copied by hand.

## 1. DNS

Create one A record (and AAAA if the server has IPv6):

| Name | Type | Value |
|---|---|---|
| `api` | A | the server's public IPv4 address |

Wait until `dig +short api.<domain>` returns that address before starting Caddy: the certificate order
fails while DNS still points elsewhere.

## 2. Settings

Add these two lines to `.env.production` on the server:

```
API_DOMAIN=api.<domain>
ACME_EMAIL=someone@<domain>
```

`API_DOMAIN` is the name Caddy requests the certificate for. `ACME_EMAIL` is where Let's Encrypt sends
expiry notices; it is not shown to users.

## 3. Start and check

```bash
docker compose --env-file .env.production -f deploy/docker-compose.prod.yml up -d
docker compose -f deploy/docker-compose.prod.yml logs -f proxy   # "certificate obtained successfully"
```

Checks:

```bash
# HTTPS answers with a valid certificate
curl -sI https://api.<domain>/ | head -n 12
# HSTS is present (helmet sets it for one year, including subdomains)
curl -sI https://api.<domain>/ | grep -i strict-transport-security
# HTTP redirects to HTTPS
curl -sI http://api.<domain>/ | grep -iE '^(HTTP|location)'
```

Expected: `HTTP/2 200`, `strict-transport-security: max-age=31536000; includeSubDomains`, and
`308` with `location: https://api.<domain>/`.

Then run the SSL Labs test for `api.<domain>` and keep the result with the release evidence. Grade A is
the acceptance level for DV-02. Certificate renewal is automatic; no cron job is needed.

## 4. Notes

- Caddy keeps certificates in the `caddy_data` volume. Do not delete that volume on the server.
- Ports 80 and 443 must be open (`sudo ufw status`); port 5432 must stay closed.
- The API trusts the proxy (`trust proxy` in `src/main.ts`) so rate limits apply per real client IP.
- HSTS means browsers refuse plain HTTP for this host for a year. Test with a staging subdomain first if
  the domain is also used for something else.
- If the certificate order fails: check DNS, that port 80 is reachable from the internet, and the Caddy
  log. `docker compose ... logs proxy` names the exact ACME error.
