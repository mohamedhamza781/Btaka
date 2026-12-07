# Engineering Progress: Batka (بتكه) Parcel Delivery Platform

Updated: 2026-11-30

## Completed Milestones

- **Phase 0: Foundation & Governance Setup (Derived from `brief.md`)**
  - Authored `docs/foundation/01-brief.md` defining Batka's Gaza Strip parcel delivery scope, 4 interfaces, and strict MVP boundaries.
  - Authored `docs/foundation/02-spec.md` with 5 formal User Stories and Gherkin Acceptance Criteria covering B2C orders, B2B merchant portal, order lifecycle FSM, offline-first Courier PWA, and Admin RBAC/audit/support.
  - Authored `docs/foundation/03-domain.md` with ubiquitous glossary, core domain invariants, and Mermaid state machines (Order Lifecycle & Complaint Lifecycle).
  - Authored `docs/foundation/04-architecture.md` and ADRs (`0001-modular-monolith.md`, `0002-hexagonal-external-ports.md`, `0003-offline-first-courier-pwa.md`).
  - Completed pre-implementation STRIDE Threat Models for Stories 1–5 in `docs/lifecycle/threat-model/story-1.md` through `story-5.md`.
- **Phase 1: Story 1 — B2C Individual Parcel Order, Distance Pricing & Electronic Payment**
  - Implemented `src/batka/shared/types.ts`, `src/batka/pricing/calculator.ts`, `src/batka/payments/ports.ts`, `src/batka/orders/ports.ts`, and `src/batka/orders/create-b2c-order.ts` using `Result<T, E>` and Hexagonal Ports.
  - Added TDD acceptance tests in `tests/batka/story-1-b2c-order.test.ts` (`ac_1_1`..`ac_1_4` + `ac_1_guest_tracking_auth`): 5/5 passing, 0 lint/type errors.

- **Phase 2: Story 2 — B2B Merchant Portal & Readiness Workflow**
  - Implemented `src/batka/merchants/types.ts`, `src/batka/merchants/ports.ts`, and `src/batka/merchants/merchant-orders.ts` (agreement pricing, `NEEDS_PREPARATION` -> `READY_FOR_PICKUP`, Admin notification, tenant-isolated `MerchantOrderView`).
  - Added TDD acceptance tests in `tests/batka/story-2-merchant-orders.test.ts` (`ac_2_1`..`ac_2_4` + `ac_2_tenant_isolation`): 10/10 total Batka tests passing.

- **Phase 3: Story 3 — Order Lifecycle, Modifications, Cancellations & Delivery Exceptions**
  - Implemented `src/batka/orders/lifecycle.ts` (8-state Order FSM, pre/post-assignment address edit & cancellation routing, delivery failure recording & Admin retry/return resolution, customer privacy projection).
  - Added TDD acceptance tests in `tests/batka/story-3-lifecycle.test.ts` (`ac_3_1`..`ac_3_4` + `ac_3_fsm_invariant`): 15/15 total Batka tests passing.

- **Phase 4: Story 4 — Courier PWA & Offline-First Task Execution**
  - Implemented `src/batka/dispatch/types.ts`, `src/batka/dispatch/ports.ts`, and `src/batka/dispatch/courier-ops.ts` (active-task-only projection, offline mutation sync with idempotency keys and FSM conflict detection, maintenance & leave requests).
  - Added TDD acceptance tests in `tests/batka/story-4-courier-ops.test.ts` (`ac_4_1`..`ac_4_3`, `ac_4_active_courier_guard`, `ac_4_sync_conflict`): 20/20 total Batka tests passing.

- **Phase 5: Story 5 — Admin Control Plane, RBAC, Audit Log, Refunds & Support**
  - Implemented `src/batka/iam/rbac-audit.ts` (RBAC permission guards + append-only `AuditLogPort` for dispatch & refunds) and `src/batka/support/complaints-and-notify.ts` (text complaint lifecycle + multi-channel `NotificationPort`).
  - Added TDD acceptance tests in `tests/batka/story-5-admin-support.test.ts` (`ac_5_1`..`ac_5_4`): 24/24 total Batka tests passing.

## Immediate Next Steps

1. **MVP Domain Complete (Stories 1–5):** All 5 Batka MVP stories are implemented with pure Hexagonal Ports, `Result<T, E>` envelopes, and passing acceptance tests.
2. **Next Phase (Adapters & UI):** Connect concrete Payment Gateway, WhatsApp/SMS, and Database adapters behind the Ports, and build the 4 Arabic RTL Light-Mode interfaces.
