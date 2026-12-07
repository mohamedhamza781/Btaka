# Domain Model: Batka (بتكه) Parcel Delivery Platform

> **Governance Foundation Document 03:** Ubiquitous Language, Invariants, State Machines & Entities.

---

## 1. Domain Glossary

| Term | Ubiquitous Definition | Identifier in Code |
| :--- | :--- | :--- |
| **Order** | A parcel delivery request (B2C individual or B2B merchant) with sender, recipient, addresses, service type, fee, and payment state. | `Order` / `OrderEntity` |
| **Tracking Number** | Unique human-readable identifier assigned to every order for authorized tracking. | `trackingNumber` |
| **B2C Customer** | An individual sender/receiver (Guest or Registered) identified by an internal ID and primary phone number. | `Customer` |
| **Merchant** | A commercial entity with a single Admin-provisioned account and custom pricing agreement. | `Merchant` / `MerchantAgreement` |
| **Courier** | A Batka-employed delivery driver with an assigned geographic zone, vehicle metadata, and shift schedule. | `Courier` |
| **Order Status** | One of the 8 core lifecycle states (`CREATED` through `DELIVERED`, `DELIVERY_FAILED`, `CANCELLED`). | `OrderStatus` |
| **Readiness State** | Merchant parcel preparation state (`READY_FOR_PICKUP` or `NEEDS_PREPARATION`). | `ReadinessStatus` |
| **Pricing Quote** | Calculated delivery fee derived from zone, distance, optional weight/volume, service tier, or merchant agreement. | `PricingQuote` |
| **Payment Transaction** | Electronic payment record gating order confirmation; no Cash on Delivery in MVP. | `PaymentTransaction` |
| **Refund / Compensation** | Admin-reviewed financial settlement for cancelled, damaged, or lost parcels (never automatic). | `RefundRequest` |
| **Audit Entry** | Immutable append-only record capturing actor, action, target ID, timestamp, and before/after diff. | `AuditLogEntry` |
| **Complaint** | Customer text support ticket optionally linked to an order (`NEW`, `IN_PROGRESS`, `AWAITING_CUSTOMER`, `CLOSED`). | `Complaint` |

---

## 2. Core Domain Invariants

| Invariant Rule | Enforcement Layer |
| :--- | :--- |
| Orders cannot enter `AWAITING_COURIER_ASSIGNMENT` or be dispatched before electronic payment succeeds. | `OrderService` / Payment Gate |
| Cash on Delivery (COD) is strictly forbidden in MVP v1. | `PaymentMethod` Type / Policy |
| Couriers cannot reject an assigned task, cannot view delivery fees/payments, and cannot chat directly with customers. | `CourierPolicy` / Projection DTOs |
| Customers cannot view courier phone number, photo, rating, or delivery count; only courier display name is visible after assignment. | `CustomerOrderView` Mapper |
| Merchants cannot self-edit expected readiness time after order submission and cannot view chronological order history logs. | `MerchantOrderService` |
| Offline courier status updates must carry an idempotency key and must never produce duplicate state transitions. | `OfflineSyncHandler` |
| Audit log entries are append-only; no user role may update or delete historical audit records. | `AuditLogRepository` |
| Phone numbers, emails, and payment tokens must never appear in plaintext application logs. | `Logger` / PII Redactor |

---

## 3. Entity State Machines

### 3.1 Order Lifecycle (8 Core States)

```mermaid
stateDiagram-v2
    [*] --> CREATED : Order drafted & priced
    CREATED --> AWAITING_COURIER_ASSIGNMENT : Electronic payment succeeded
    CREATED --> CANCELLED : Abandoned or cancelled before payment
    AWAITING_COURIER_ASSIGNMENT --> COURIER_ASSIGNED : Admin manually assigns courier
    AWAITING_COURIER_ASSIGNMENT --> CANCELLED : Customer/Merchant cancels directly
    COURIER_ASSIGNED --> PARCEL_PICKED_UP : Courier confirms pickup
    COURIER_ASSIGNED --> CANCELLED : Admin approves cancellation request
    PARCEL_PICKED_UP --> OUT_FOR_DELIVERY : Courier starts delivery leg
    PARCEL_PICKED_UP --> CANCELLED : Admin approves return/cancellation
    OUT_FOR_DELIVERY --> DELIVERED : Courier marks delivered
    OUT_FOR_DELIVERY --> DELIVERY_FAILED : Courier records failure reason
    DELIVERY_FAILED --> OUT_FOR_DELIVERY : Admin approves retry (free or paid)
    DELIVERY_FAILED --> CANCELLED : Admin closes & returns parcel
    DELIVERED --> [*]
    CANCELLED --> [*]
```

### 3.2 Complaint & Support Lifecycle

```mermaid
stateDiagram-v2
    [*] --> NEW : Customer submits text complaint
    NEW --> IN_PROGRESS : Admin begins review
    IN_PROGRESS --> AWAITING_CUSTOMER : Admin replies & requests info
    AWAITING_CUSTOMER --> IN_PROGRESS : Customer replies
    IN_PROGRESS --> CLOSED : Admin resolves & closes
    AWAITING_CUSTOMER --> CLOSED : Admin closes
    CLOSED --> [*]
```
