# Test results — 2026-12-18

`npm run typecheck` ✅ · `npm run lint` ✅ · `npm run build` ✅ · `npm test` ✅ **48/48**

| # | Requirement | Test |
|---|---|---|
| 1 | Two customers, same stylist & time → exactly one succeeds (online holds and walk-in/phone) | integration |
| 2 | Two different stylists at the same time both succeed | integration |
| 3 | Two-hour appointment occupies all 8 × 15-min units; overlapping slots return 409 | domain + integration |
| 4 | Expired holds release availability; confirming an expired hold fails safely | integration |
| 5 | Cancellation frees units and queues a Google Calendar delete | integration |
| 6 | Reschedule into a taken slot → 409, original time, version and units unchanged | integration |
| 7 | Staff-specific price applied and snapshotted; later price edits don’t change it | domain + integration |
| 8–10 | Haircut 1,000@50% = 500 · Pedicure 2,000@30% = 600 · Hair Colour 5,000@20% = 1,000 | domain + integration |
| 11 | Discounts follow the configured basis (net vs original) | domain + integration |
| 12 | Partial payment → pending commission → settles to earned; refund reverses commission proportionally | integration |
| 13 | Duplicate checkout (same key, concurrent) → one invoice, one commission line, one points entry | integration |
| 14 | Loyalty redemption above balance rejected; balance can’t go negative | domain + integration |
| 15 | Payroll payment (double-submitted) pays once and adds no extra commission expense | domain + integration |
| 16 | Stylist gets 403 on owner reports/finance/customers; sees only own bookings without phone numbers; CSRF enforced | integration |
| 17 | Text.lk failure (simulated 503) leaves the booking confirmed; outbox retries | integration |
| 18 | Broken Google Calendar connection doesn’t affect booking | integration |
| 19 | Every journal entry balanced; trial balance balanced; journal rows immutable | integration |
| 20 | Tenant A cannot read tenant B; A’s session invalid on B’s domain | integration |
| 21 | Production build ✅; browser E2E (Chrome): login → walk-in booking → drag calendar → POS checkout → dashboard figures correct; mobile layouts (390px) for website, POS and staff portal checked | manual E2E script |

Integration tests run the real Worker bundle against SQLite/D1 via Miniflare (`tests/worker.integration.test.ts`).
Not tested with live credentials (not yet supplied): Text.lk sending, Google OAuth, Turnstile, Cloudflare production deploy.
