# Runbook — Batka (بتكه) in Production

## Deploy

Merge to `main` → the deploy workflow runs all governance gates, deploys to staging, runs smoke tests, and waits for human approval to promote to production.

## Roll Back (First, Before You Debug)

1. In GitHub Actions, re-run the production job of the last good commit, or run: `./deploy.sh production <last-good-sha>`.
2. If a database migration ran: migrations must follow expand-then-contract so the previous version still works with the new schema. Never run a destructive down-migration in a hurry.
3. If the incident is isolated to a new feature or external provider: toggle its feature flag off (no deploy needed), or enable the Admin order-pause banner with a clear Arabic maintenance message.

## Incident: Orders or Payments Fail

1. Check structured logs for `event="order.create.failed"` or `event="payment.gateway.failed"` in the last 15 minutes, grouped by `error`.
2. **Payment Gateway errors / timeouts:** Orders must remain in `CREATED` (never `AWAITING_COURIER_ASSIGNMENT`) until payment succeeds. Check provider status page and pause incoming orders if needed.
3. **Notification (WhatsApp / SMS) failures:** Order state transitions still stand; inspect `NotificationPort` retry queue and provider health.
4. **Offline Courier Sync conflicts:** Check `event="courier.sync.conflict"` for stale transitions against Admin-cancelled orders.
5. **Database errors:** Check connection pool and disk; roll back immediately if errors started after a deploy.
6. Record the incident timeline as you go. Afterward, add a blameless post-incident note in `docs/incidents/` and at least one regression test or alert.

## Who

On call this week: `<name, phone>`. Operations Lead (business & dispatch decisions): `<name, phone>`.
