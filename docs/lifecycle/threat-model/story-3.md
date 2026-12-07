# Threat Model: Story 3 (Order Lifecycle, Modifications & Delivery Exceptions)

> **Threat Model Standard:** STRIDE Analysis for Order FSM Integrity, Cancellation Rules & Privacy Boundaries.

---

## 1. Scope & Protected Assets

- **Asset 1:** Order Finite State Machine (`OrderStatus`) integrity and chronological timeline.
- **Asset 2:** Courier personal privacy (phone number, photo, rating, delivery count) from B2C customers.
- **Asset 3:** Financial integrity during post-assignment edits, cancellations, and retry fees.

---

## 2. STRIDE Analysis & Mitigations

| Threat Category | Potential Attack Vector | Control / Mitigation | Verification Test |
| :--- | :--- | :--- | :--- |
| **Spoofing** | Unauthorized actor triggers an order cancellation or delivery failure. | Verify actor role and ownership/assignment (`order.courierId === actor.id` for courier transitions; `order.customerId === actor.id` for customer requests). | `ac_3_actor_authorization` |
| **Tampering** | Invalid state jump (e.g., `CREATED` directly to `DELIVERED` bypassing payment and pickup). | Enforce strict `canTransition(from, to)` FSM guard in domain layer; reject invalid transitions with typed `InvalidTransition` error. | `ac_3_fsm_invariant` |
| **Tampering** | Customer directly cancels or edits address after `COURIER_ASSIGNED` without Admin review. | Domain rule blocks direct mutation once `status >= COURIER_ASSIGNED`, routing instead to a pending `OrderChangeRequest` / `CancellationRequest` for Admin. | `ac_3_2` |
| **Repudiation** | Courier marks `DELIVERY_FAILED` without a reason or timestamp. | Require structured `DeliveryFailureReason` enum and server/sync timestamp on all `DELIVERY_FAILED` transitions. | `ac_3_3` |
| **Information Disclosure** | B2C Customer API response leaks courier phone number, photo, rating, or delivery count. | `CustomerOrderView` mapper explicitly projects `courierDisplayName` only and strips all other courier attributes (`ac_3_4`). | `ac_3_4` |
| **Denial of Service** | Repeated cancellation/edit requests spam Admin notifications. | Enforce at most one open pending cancellation/edit request per order. | `ac_3_2` |
| **Elevation of Privilege** | Customer or Merchant self-approves a free retry after `DELIVERY_FAILED`. | Only Admin with `order:manage` permission can transition `DELIVERY_FAILED` -> `OUT_FOR_DELIVERY` and set retry fee policy. | `ac_3_3` |
