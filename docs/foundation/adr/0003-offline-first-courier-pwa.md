# ADR-0003: Offline-First Courier PWA with Idempotent Sync

Status: Accepted · 2026-11-30 · Owner: Batka Engineering

## Context

Couriers operate across Gaza Strip governorates where mobile internet connectivity may drop intermittently. Couriers must be able to view pre-loaded assigned tasks and record pickup/delivery/failure transitions offline, syncing safely when connectivity returns without duplicate operations or corrupted state.

## Decision

Build the Courier interface as an offline-capable Progressive Web App (PWA) with local queued mutations:
- Pre-loaded active tasks are cached locally on the device.
- New task assignments are NOT received offline.
- Every offline status transition is tagged with a client-generated `idempotencyKey` (UUID) and `clientTimestamp`.
- The backend sync endpoint deduplicates by `idempotencyKey` and validates transitions against the Order FSM, returning structured conflict/idempotent-replay results.

## Consequences

- Couriers can complete pickup and delivery button actions seamlessly during network outages.
- Duplicate retries from flaky networks cannot double-transition an order or corrupt chronological timelines.
- If Admin cancelled or reassigned an order while the courier was offline, the sync handler rejects the stale transition with a clear conflict resolution status for Admin/Courier visibility.
