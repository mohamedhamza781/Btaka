# Threat Model: Story 4 (Courier PWA & Offline-First Task Execution)

> **Threat Model Standard:** STRIDE Analysis for Courier Authentication, Offline Sync Idempotency & Data Minimization.

---

## 1. Scope & Protected Assets

- **Asset 1:** Courier session credentials and locally cached task queue in Courier PWA.
- **Asset 2:** Order state consistency during offline-to-online synchronization.
- **Asset 3:** Customer/Merchant financial data (must remain hidden from couriers).

---

## 2. STRIDE Analysis & Mitigations

| Threat Category | Potential Attack Vector | Control / Mitigation | Verification Test |
| :--- | :--- | :--- | :--- |
| **Spoofing** | Deactivated or terminated courier continues using cached PWA session to submit status updates. | Admin deactivation immediately revokes courier refresh/session tokens; sync endpoint verifies `courier.isActive === true` before accepting queued mutations. | `ac_4_active_courier_guard` |
| **Tampering** | Duplicate network retries or malicious replay of an offline `DELIVERED` mutation corrupts timeline. | Every offline mutation requires a unique `idempotencyKey`; server stores processed keys and returns idempotent success without re-applying state changes (`ac_4_2`). | `ac_4_2` |
| **Tampering** | Stale offline `PARCEL_PICKED_UP` sync arrives after Admin already cancelled the order. | Sync handler validates against current server `OrderStatus` via FSM; invalid/stale transitions are rejected with a `Conflict` result and flagged for Admin. | `ac_4_sync_conflict` |
| **Repudiation** | Courier claims a delivery was completed offline at a different time. | Store both `clientTimestamp` and `serverSyncedAt` in the order event log for full operational auditability. | `ac_4_2` |
| **Information Disclosure** | Courier task payload exposes delivery fee, payment method, or historical ratings/deliveries. | `CourierTaskView` projection strictly omits `fee`, `paymentStatus`, `rating`, and completed/historical tasks (`ac_4_1`). | `ac_4_1` |
| **Denial of Service** | Unbounded offline sync batch exhausts server memory. | Cap sync batch size (e.g., max 50 mutations per request) and validate payload schema strictly. | `ac_4_batch_limit` |
| **Elevation of Privilege** | Courier attempts to reject an assigned task or reassign it to another courier. | No reject/reassign endpoint exists for `COURIER` role; courier must message Admin via internal chat (`ac_4_1`). | `ac_4_1` |
