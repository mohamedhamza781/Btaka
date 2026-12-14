# BATKA Engineering Audit and Implementation Plan

Date: 2026-12-14. Scope: working tree including the uncommitted Story 7 (authentication) changes.

**Method and limits.** Static reading of the server, Prisma schema and adapters, plus targeted searches of the client. No database was available, so there is no `EXPLAIN ANALYZE`, no latency figure and no runtime test of the Prisma adapters. Client views were searched, not read in full.

## 1. Current architecture

- React 19 + MUI single-page app (Vite), deployed target Vercel.
- Express 4 + TypeScript modular monolith with partial hexagonal ports, deployed target Render.
- Prisma 6 + PostgreSQL. An in-memory mode is used when `DATABASE_URL` is absent.
- Real-time: Server-Sent Events held in process memory.
- Images: base64 strings stored in PostgreSQL.
- Not present: Redis, Socket.IO, Cloudflare, Zod, Helmet, background jobs, monitoring, load tests.

## 2. Findings

**Status 2026-12-14:** Fixed and covered by tests (stories 8-13 in `tests/batka/`): C1, C3, H1-H4, H10, M1, M3-M5, M7, M9. Also done: H5 indexes (migration not yet run on a database), M6 (customer events now reach the order owner only), M8 route splitting, L2 (0 lint errors), L3 (logout ends the session), request ids and graceful shutdown from M10. Coverage: `api-validation-coverage.md`.

**Update 2026-12-14:** C2 is replaced by manual transfer review (spec Story 10) and H7 by zone pricing (Story 11). H6 has a receipt storage adapter that stays off until a Cloudflare account is configured; ad images and old receipts stay in the database. Both new migrations are not yet run on a database.

**Still open:** C4, H6, H8, H9, M2, M10 error tracking, L1, L4, SSE replay, and development-only `npm audit` advisories. Rate limits are per process; verify `TRUST_PROXY_HOPS` on the deployed proxy chain.

### Critical

| ID | Finding | Location |
| :--- | :--- | :--- |
| C1 | Async route errors are not caught. A database error terminates the API process (observed on login). | all routers, `server/app.ts` |
| C2 | The payment gateway is a stub that always succeeds. Orders are recorded as paid with a transaction id although no money moved, which also distorts cash-on-delivery and settlement figures. | `server/shared/store.ts` (`paymentGateway`) |
| C3 | A fixed zone fee overwrites the order fee after the charge, so the order fee and the payment amount can differ. | `server/modules/orders/b2c.routes.ts` |
| C4 | The admin overview loads every order, audit entry, complaint and base64 image on each call, without pagination. It grows without bound and is re-fetched by dashboards. | `admin-support-repository.adapter.ts` (`getOverview`) |

### High

| ID | Finding | Location |
| :--- | :--- | :--- |
| H1 | No schema validation. Bodies are cast, so malformed input reaches business logic and Prisma (for example `mutations`, `req.body.sender`, `Number()` on money fields yielding `NaN` or negative values). | all routers |
| H2 | A courier can accept any unassigned order, including unapproved, cancelled or delivered ones. | `dispatch-repository.adapter.ts` (`acceptOrder`) |
| H3 | Assignment and ops decisions do not check the order state, so a delivered order can be reassigned or cancelled. Multi-step writes are not transactional. | `admin-support-repository.adapter.ts` |
| H4 | Guest complaints are now attributed to one shared `guest_anon` record and the guest phone is lost. Introduced by the Story 7 change. | `server/app.ts` |
| H5 | No secondary indexes exist, only primary and unique keys. | `prisma/schema.prisma` |
| H6 | Receipt and ad images are stored as base64 in PostgreSQL and returned inside list responses. | schema, adapters |
| H7 | Delivery distance is a placeholder (5 km same governorate, otherwise 14 km). | `server/shared/store.ts` |
| H8 | Finance endpoints only write an audit entry; courier and merchant balances never change. Courier payout requests are not stored. | `admin.routes.ts`, `courier.routes.ts` |
| H9 | Ratings, merchant chat and notification history live only in memory and are lost on restart. Chat is shared by all merchants. | `server/shared/store.ts`, `realtime-hub.ts` |
| H10 | `npm audit` reports 3 high and 1 moderate advisories in the Express dependency chain. | `package.json` |

### Medium

| ID | Finding |
| :--- | :--- |
| M1 | Partial intake, pricing and payment-setting updates fall back to in-memory defaults instead of stored values, so they can overwrite saved configuration after a restart. |
| M2 | Money is stored as `Float`. |
| M3 | Tracking numbers and ids derive from the clock and a counter that resets on restart; they are predictable and can collide. |
| M4 | OTP codes and reset tokens never expire. |
| M5 | No security headers; one 6 MB JSON limit applies to every route; only login has a rate limit. |
| M6 | Customer notifications are broadcast to every signed-in customer. SSE has no replay after reconnect. |
| M7 | Configuration reads perform an `upsert`, including on `/api/health`. |
| M8 | The client is one 745 kB JavaScript chunk; there is no route-level code splitting. |
| M9 | Offline-sync idempotency keys are global rather than scoped to a courier, and the check and write are not atomic. |
| M10 | No structured request logging, request ids, error tracking or graceful shutdown. |

### Low

| ID | Finding |
| :--- | :--- |
| L1 | Courier rating and plate number are hard-coded. |
| L2 | `npm run lint` fails (unused variables in client views, and generated or example folders are linted). |
| L3 | Staff, courier and merchant portals have no logout control. |
| L4 | CORS defaults to `*` (cookies are not sent cross-origin with this setting). |

### Checked and not found

- SQL injection: no `$queryRaw` or `$executeRaw` usage; all access goes through parameterized Prisma calls.
- HTML injection in the client: no `dangerouslySetInnerHTML` or `innerHTML`; banner links are restricted to `http(s)`.

## 3. Implementation plan

One item per change, each with a test first and `typecheck`, tests and web build afterwards.

| Step | Items | Needs | Main risk | Accepted when |
| :--- | :--- | :--- | :--- | :--- |
| 1 | C1 error handling | nothing | low | A failing database returns `503` and the process stays up |
| 2 | H4 guest complaint identity | nothing | low | The guest phone is kept and cannot take over an account |
| 3 | C3 fee computed before charge | nothing | pricing behaviour | Payment amount equals order fee |
| 4 | H2, H3 state guards and transactions | nothing | blocks flows that rely on the gap | Illegal transitions are rejected with no write |
| 5 | M1 configuration updates | nothing | low | Omitted fields keep stored values |
| 6 | H1 Zod validation per module | `zod` | rejects payloads the client sends today | Every input-accepting endpoint has a strict schema and a coverage table |
| 7 | M5, H10 headers, limits, Express upgrade | `helmet`, pinned Express patch | CSP can break MUI styles | Audit is clean; headers present |
| 8 | C4, H5 pagination and indexes | a running database | API contract change for dashboards | Overview is paged; plans use the new indexes |
| 9 | M8, L2, L3 frontend and lint | nothing | low | Routes are split; lint passes |
| 10 | C2 payments, H7 distance, H8 ledger | business decisions | financial correctness | Defined with the owner |
| 11 | H6 Cloudflare Images | Cloudflare account and token | migrating stored images | New uploads bypass the server; old records still render |
| 12 | M10 monitoring, k6 load tests | Sentry DSN, k6 | none | Errors are reported; a baseline is recorded |

### Recommended deferrals

For hundreds of orders per day on one instance, Redis, Socket.IO, BullMQ and load balancing add cost and operating work without a measured need. Revisit them when load tests show one instance is insufficient or a second instance is required. The existing SSE channel is enough until then.

## 4. Decisions needed from the owner

1. Approval to add `zod` and `helmet` and to upgrade Express (AGENTS.md rule 8).
2. How customers really pay (gateway, bank transfer with receipt review, or cash).
3. Which SMS provider delivers OTP codes.
4. Whether to defer Redis, Socket.IO, BullMQ and load balancing as recommended.
