# Specification: Batka (بتكه) Parcel Delivery Platform · Version 1.0

> **Governance Foundation Document 02:** Formal User Stories & Acceptance Criteria.

---

## 1. Goal

Provide a unified, reliable, and extensible parcel delivery operations platform (**Batka**) serving individuals, merchants, employed couriers, and central operations across all governorates of the Gaza Strip, with strict electronic-payment gating, offline-capable courier execution, RBAC, and immutable audit logging.

---

## 2. Roles & Permissions

| Role | Permissions & Operational Scope |
| :--- | :--- |
| **Customer (Guest / Registered)** | Create B2C orders, manage saved addresses (registered), pay electronically, view own order timeline, request cancellation/edit, file text complaints, rate courier post-delivery. |
| **Merchant (Business Account)** | Single-login account created by Admin; create B2B orders for off-platform customers, set/confirm readiness, pay per agreement, view current order status and assigned courier name/phone, chat with Admin. |
| **Courier (Employed Driver)** | Phone+password login via Admin-managed account; view active assigned tasks only (no fees/history/ratings), update task status via buttons (online/offline), set availability per shift, send maintenance/leave requests, chat with Admin. |
| **Admin / Staff (RBAC)** | Email+password login; granular RBAC permissions (view/create/edit/delete/approve/section access), manual dispatch, pricing & operating hours control, refund/compensation decisions, immutable audit log inspection. |

---

## 3. Scope (MoSCoW)

- **Must Have:**
  - B2C individual parcel delivery (door-to-door & off-platform store pickup) for guests and registered users.
  - B2B merchant portal with Admin-provisioned single account, readiness workflow, and custom pricing agreements.
  - Electronic-only payment gating (order not confirmed for dispatch until payment succeeds) via pluggable Payment Port.
  - 8-state Order Finite State Machine with chronological timeline (B2C) and current status (B2B).
  - Offline-first Courier PWA supporting pre-loaded task status updates with idempotent conflict-safe sync.
  - Central Admin Dashboard with manual dispatch, dynamic pricing, operating hours/pause controls, RBAC, and immutable Audit Log.
  - Text-based Complaints/Support workflow and Admin-configurable Notifications (in-app, WhatsApp, SMS via Ports).
- **Should Have:**
  - Courier rating (1–5 stars + optional comment) hidden from customers and couriers, visible to Admin.
  - Courier vehicle metadata, maintenance reports, and leave/shift-change requests.
- **Won't Have (MVP v1):**
  - Cash on Delivery (COD), live GPS courier tracking, OTP/photo/signature proof of delivery, PDF receipts/waybills, bulk Excel import, or in-app store/product browsing.

---

## 4. User Stories & Acceptance Criteria

### Story 1: B2C Individual Parcel Order, Dynamic Pricing & Electronic Payment

**As an** individual customer (guest or registered),  
**I want to** create a parcel delivery order with pickup/delivery details, see the calculated fee upfront, and pay electronically,  
**So that** my parcel is confirmed and queued for courier assignment without manual phone coordination.

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 1.1 | Platform is accepting orders and customer enters text-based pickup/delivery addresses, sender/recipient info, parcel brief, service type (standard/express), and schedule (immediate/scheduled) | System calculates delivery fee using active Admin distance-based pricing rules (pickup-to-delivery) | Delivery fee is displayed clearly before order confirmation and electronic payment |
| 1.2 | Customer confirms order and submits electronic payment through the configured Payment Port | Payment succeeds | Order transitions to `AWAITING_COURIER_ASSIGNMENT` and appears in Admin dispatch queue |
| 1.3 | Customer submits electronic payment | Payment fails or is cancelled | Order is NOT financially approved or queued for dispatch, and customer receives a typed payment failure result |
| 1.4 | Admin has paused incoming orders with a custom maintenance/pause message | Customer attempts to create a new order | New order creation is blocked with the Admin pause message, while existing active orders continue processing normally |

---

### Story 2: B2B Merchant Order Creation & Readiness Workflow

**As a** registered merchant with an Admin-provisioned business account,  
**I want to** submit delivery orders for my off-platform customers, indicate parcel readiness, and view my agreement-based delivery fee,  
**So that** Batka dispatches a courier once my parcel is ready for pickup.

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 2.1 | Admin has created a single business account and pricing agreement for the merchant | Merchant logs in and creates an order with customer, recipient, address, and parcel description | Delivery fee is calculated per the merchant's agreement (including fee-payer responsibility) and displayed before confirmation |
| 2.2 | Merchant creates an order that requires preparation | Merchant selects `NEEDS_PREPARATION` and enters expected readiness time | Order is recorded with readiness status and merchant cannot self-edit the expected readiness time after submission |
| 2.3 | Merchant order is in `NEEDS_PREPARATION` state | Merchant clicks "Ready for Pickup" (`READY_FOR_PICKUP`) | Order readiness updates and Admin is notified for courier dispatch |
| 2.4 | Courier is assigned to a merchant order | Merchant views the order | Merchant sees only the current order status plus the assigned courier's name and phone number (no full timeline) |

---

### Story 3: Order Lifecycle, Modifications, Cancellations & Delivery Exceptions

**As a** customer, merchant, or operations admin,  
**I want** order status transitions, edits, cancellations, and delivery failures to follow strict lifecycle rules,  
**So that** every parcel is tracked accurately and exceptions are handled transparently.

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 3.1 | Order is in `AWAITING_COURIER_ASSIGNMENT` (before courier assignment) | Customer or merchant edits pickup/delivery address or cancels the order | Change or cancellation succeeds directly; customer/merchant timeline reflects the `CANCELLED` state |
| 3.2 | Order has a courier assigned (`COURIER_ASSIGNED` or `PARCEL_PICKED_UP`) | Customer requests address edit or order cancellation | Request is routed to Admin for approval/rejection and fee/return determination rather than executing automatically |
| 3.3 | Courier cannot complete delivery (recipient absent, phone off, refused, wrong address, unreachable) | Courier records `DELIVERY_FAILED` with a structured reason | Order transitions to `DELIVERY_FAILED`, Admin is alerted to decide free/paid retry or return-to-sender |
| 3.4 | Guest or registered customer looks up an order (`trackingNumber` + sender/recipient phone for guests) assigned to a courier | Order page loads | Customer sees chronological status timestamps and courier name only (phone, photo, rating, and delivery count remain hidden) |

---

### Story 4: Courier PWA & Offline-First Task Execution

**As an** employed Batka courier,  
**I want to** view only my currently assigned tasks, update pickup/delivery statuses even when offline, and submit operational requests,  
**So that** field deliveries continue reliably despite intermittent connectivity in Gaza.

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 4.1 | Courier logs into the Courier PWA with phone number and password | Task list loads | Courier sees only currently assigned active tasks without delivery fees, payment details, past history, or ratings |
| 4.2 | Courier has pre-loaded tasks and loses internet connectivity | Courier taps pickup or delivered button offline | Transition is queued locally with an idempotency key and synced automatically upon reconnection without duplicate mutations |
| 4.3 | Courier encounters a vehicle issue or needs time off | Courier submits a text maintenance report or leave/shift-change request | Request is recorded with status (`NEW` for maintenance, `PENDING` for leave) and Admin receives a dashboard notification |

---

### Story 5: Admin Control Plane, RBAC, Audit Log, Refunds & Support

**As an** operations administrator,  
**I want** centralized control over dispatch, pricing, RBAC permissions, immutable audit logs, refunds, and customer complaints,  
**So that** Batka operates securely, transparently, and in compliance with operational policies.

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 5.1 | Staff member has an RBAC role without `dispatch:assign` or `refund:approve` permission | Staff attempts to assign a courier or approve a refund | Action is denied with an authorization failure and no state mutation occurs |
| 5.2 | Any privileged Admin action (order edit, dispatch, pricing change, refund, role change) executes | Operation completes | An append-only Audit Log entry records actor, action type, target entity, timestamp, and before/after state; non-privileged users cannot edit or delete it |
| 5.3 | Customer submits a text complaint (optionally linked to an order) | Admin reviews and updates status (`NEW`, `IN_PROGRESS`, `AWAITING_CUSTOMER`, `CLOSED`) | Customer can view complaint status and Admin replies without direct live chat or image uploads |
| 5.4 | Order status changes or operational event occurs (new order, cancellation, delivery failure, maintenance, leave) | Notification dispatcher runs | Notifications are sent via configured channels (In-App, WhatsApp, SMS) through the abstract Notification Port |

---

### Story 6: Payment Transfer Receipt Verification & Scheduled Intake Blackout Window

**As an** operations administrator or dispatcher,  
**I want to** inspect customer/merchant transfer receipt images in the Admin and Operations dashboards and configure a recurring daily intake blackout time window,  
**So that** electronic/bank transfers are verified before dispatch and orders from stores and customers are automatically blocked during non-operating hours.

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 6.1 | Customer or merchant uploads a transfer receipt image (`data:image/...` or URL) when submitting an order | Order is persisted | `PaymentTransaction.receiptUrl` stores the receipt image and both Admin and Operations dashboards display the image with full-size preview for payment verification |
| 6.2 | Admin or Operations configures a daily blackout window (`blackoutEnabled = true`, `blackoutStart`, `blackoutEnd` in `HH:mm` format, supporting both same-day and overnight ranges) | Current local time falls inside `[blackoutStart, blackoutEnd)` | `isAcceptingOrders()` returns `{ accepting: false }` with the configured pause message, and both B2C and B2B order creation endpoints + UIs block new orders |
| 6.3 | Manual `acceptingOrders` is `true` and current local time is outside the blackout window (or `blackoutEnabled = false`) | Customer or merchant submits an order | Order intake is allowed normally |
