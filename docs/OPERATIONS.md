# Operations: deploy, secrets, integrations, backups, costs

## 1. First deployment (Cloudflare)
```bash
npx wrangler login
npx wrangler d1 create five-seasons-erp            # copy database_id into worker/wrangler.toml
npx wrangler d1 create five-seasons-erp-staging    # copy into [env.staging]
npm run db:migrate:remote                          # applies worker/migrations in order
npx wrangler secret put SETUP_TOKEN --config worker/wrangler.toml
npm run deploy                                     # builds and deploys
curl -X POST https://<worker-url>/api/v1/auth/setup -H 'Content-Type: application/json' \
  -d '{"setupToken":"<SETUP_TOKEN>","email":"owner@…","password":"<strong>","displayName":"Sachindra Sathsara"}'
npx wrangler secret delete SETUP_TOKEN --config worker/wrangler.toml   # setup works only once anyway
```
Set `PUBLIC_SITE_URL` in `wrangler.toml` to the real domain and add a custom domain in the Cloudflare dashboard.
Always deploy to **staging** first (`npm run db:migrate:staging && npm run deploy:staging`), test, then production.
Migrations are additive — never reset production data.

## 2. Text.lk SMS
1. Text.lk dashboard → Developers → copy API token. Request the sender ID **FIVESEASONS** (approval required).
2. `npx wrangler secret put TEXTLK_API_TOKEN` and set `TEXTLK_SENDER_ID` (secret or var).
3. ERP → Settings → Modules: turn **SMS test mode off**. Send a test from ERP → SMS → Send test.
API used: `POST https://app.text.lk/api/v3/sms/send` (Bearer token, JSON `recipient`, `sender_id`, `type`, `message`) — per https://text.lk/docs/send-sms/.
Sinhala SMS are Unicode (70 chars/segment) and cost more segments; templates show segment counts.

## 3. Google Calendar
1. Google Cloud Console → enable Google Calendar API → OAuth consent screen → OAuth client (Web).
2. Authorised redirect URI: `https://<your-domain>/api/v1/oauth/google/callback`.
3. Secrets: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `TOKEN_ENC_KEY` (`openssl rand -base64 32`).
4. ERP → Settings → Integrations → Connect (salon or per stylist). Optional “block busy times” imports free/busy only.

## 4. Turnstile (bot protection for public booking)
Create a Turnstile widget, `wrangler secret put TURNSTILE_SECRET`, and add the site key to website content (`turnstileSiteKey`). Without the secret, verification is skipped (development).

## 5. R2 media
`npx wrangler r2 bucket create five-seasons-media`, uncomment `[[r2_buckets]]` in `wrangler.toml`, redeploy. Public images are served from `/media/<id>`; receipts are private (staff-only download).

## 6. Payments
Card payments are recorded manually with the slip/approval reference — no card numbers are ever stored. Online gateway integration stays disabled until merchant credentials are supplied.

## 7. Backup & recovery
- D1 Time Travel lets you restore the database to any minute in the retention window: `npx wrangler d1 time-travel restore five-seasons-erp --timestamp=<ISO>`.
- Weekly export (keep off-site): `npx wrangler d1 export five-seasons-erp --remote --output=backup-$(date +%F).sql`.
- Restore into a new DB for verification first: `wrangler d1 create five-seasons-restore` → `wrangler d1 execute five-seasons-restore --remote --file=backup.sql`.
- Journal and audit tables are append-only by design; corrections are new entries.

## 8. Cost notes (verify current pricing before launch)
Workers, D1, R2 and Cron run within Cloudflare’s free/low tiers for a single salon at typical volume, but quotas and prices change — check https://developers.cloudflare.com/workers/platform/pricing/ and the D1/R2 pricing pages, and set usage notifications in the dashboard. SMS (Text.lk) is billed separately per segment; reminders (24h + 1h) roughly triple SMS per booking — toggle them in Settings if needed.

## 9. Monitoring
Workers observability is enabled (`[observability]`). ERP → Settings shows integration status; `/api/v1/admin/system/health` reports cron job runs and outbox status.

## 10. Cloudflare Workers Builds (auto-deploy from GitHub)
Build command: `npm run build` · Deploy command: `npm run cf:deploy` · Root: `/`.
`cf:deploy` applies new D1 migrations (never resets data) and then deploys the Worker + website.
Live URL: https://five-seasons.fiveseasons.workers.dev (website `/`, ERP `/admin`, staff `/staff`).
