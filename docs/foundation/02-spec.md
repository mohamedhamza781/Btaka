# Specification: Batka (بتكه) Parcel Delivery Platform · Version 1.0

> **Governance Foundation Document 02:** Formal User Stories & Acceptance Criteria.

---

## 1. Goal

Provide a unified, reliable, and extensible parcel delivery operations platform (**Batka**) serving individuals, merchants, employed couriers, and central operations across all governorates of the Gaza Strip, with strict electronic-payment gating, RBAC, and immutable audit logging.

---

## 2. Roles & Permissions

| Role | Permissions & Operational Scope |
| :--- | :--- |
| **Customer (Guest / Registered)** | Create B2C orders, manage saved addresses (registered), pay electronically, view own order timeline, request cancellation/edit, file text complaints, rate courier post-delivery. |
| **Merchant (Business Account)** | Single-login account created by Admin; create B2B orders for off-platform customers, set/confirm readiness, pay per agreement, view current order status and assigned courier name/phone, chat with Admin. |
| **Courier (Employed Driver)** | Phone+password login via Admin-managed account; view active assigned tasks only (no fees/history/ratings), update task status via buttons (online; without a connection, operations staff record the stage), set availability per shift, send maintenance/leave requests, chat with Admin. |
| **Admin / Staff (RBAC)** | Email+password login; granular RBAC permissions (view/create/edit/delete/approve/section access), manual dispatch, pricing & operating hours control, refund/compensation decisions, immutable audit log inspection. |

---

## 3. Scope (MoSCoW)

- **Must Have:**
  - B2C individual parcel delivery (door-to-door & off-platform store pickup) for guests and registered users.
  - B2B merchant portal with Admin-provisioned single account, readiness workflow, and custom pricing agreements.
  - Electronic-only payment gating (order not confirmed for dispatch until payment succeeds) via pluggable Payment Port.
  - 8-state Order Finite State Machine with chronological timeline (B2C) and current status (B2B).
  - Courier PWA for task status updates with idempotent, conflict-safe writes; no offline mode (Story 26).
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
**So that** field deliveries continue reliably in Gaza.

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 4.1 | Courier logs into the Courier PWA with phone number and password | Task list loads | Courier sees only currently assigned active tasks without delivery fees, payment details, past history, or ratings |
| 4.2 | Courier has pre-loaded tasks and loses internet connectivity | Courier taps pickup or delivered button offline | Nothing is queued on the device (superseded by Story 26); the courier is told the update was not saved, and staff can record it |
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

---

### Story 7: Authentication and Access Control

**As a** platform owner,
**I want** every account to prove its identity and reach only its own data,
**So that** the system can be exposed on the public internet.

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 7.1 | A staff, merchant or courier account exists | Login is attempted | A session is issued only when the password matches the stored scrypt hash and the account is active; repeated failures are rate-limited |
| 7.2 | A successful login | The server responds | The session is a signed, expiring, `HttpOnly`, `SameSite=Lax` cookie (`Secure` in production) |
| 7.3 | A request without a valid session for the required role | It targets admin, courier, merchant, customer-data or notification endpoints | It is rejected with `401` (order listing returns an empty list) and no state changes |
| 7.4 | A signed-in staff member lacks the permission for an action | The action is attempted | It is rejected with `403`; staff cannot change their own permissions |
| 7.5 | A signed-in merchant, courier or customer | The request names another account id | The session identity is used and the supplied id is ignored |
| 7.6 | A customer password is being set | The caller has no verified OTP token for that phone | The request is rejected |
| 7.7 | The server runs in production | Demo OTP delivery is not explicitly enabled | OTP issuance is refused |

---

### Story 8: Reliability and Order Integrity

**As a** platform owner,  
**I want** failures and illegal actions to be refused safely,  
**So that** orders and payments stay consistent.

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 8.1 | The database is unavailable | Any request needs it | The API answers `503` and keeps running; malformed JSON answers `400` without internal details |
| 8.2 | A fixed fee exists between two areas | A B2C order is quoted and paid | Quote, charge, receipt and order carry the same fee |
| 8.3 | A guest files a complaint | It is stored | It is filed under the guest phone and can never be filed under a registered account |
| 8.4 | An order is delivered or cancelled, or not in the required state | Assignment, acceptance, rejection, failure, return or ops decision is attempted | It is refused with no write |
| 8.5 | Configuration was saved earlier | A partial update arrives | Omitted settings keep their stored values |

---

### Story 9: Request Validation and HTTP Hardening

**As a** platform owner,
**I want** every request checked before it reaches business logic,
**So that** malformed or hostile input cannot change data or exhaust the server.

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 9.1 | Any API route | A request carries unknown properties, wrong types or malformed ids in body, query or params | It is rejected with `400 ValidationError` |
| 9.2 | Any API response | It is sent | Security headers are present and the framework is not disclosed |
| 9.3 | A route that does not carry images | The JSON body exceeds 100 kB | It is rejected with `413` |
| 9.4 | An unauthenticated endpoint | One client repeats it beyond its limit | It is rejected with `429` |

---

### Story 10: Manual Transfer Payment Review

**As an** operations staff member,
**I want** to check the transfer notification image of an order and record it as paid,
**So that** no parcel is dispatched before the money is verified.

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 10.1 | A customer or merchant | Submits an order without an uploaded PNG, JPEG or WebP receipt image | It is rejected with `400 ReceiptRequired`; remote links are not accepted |
| 10.2 | An order whose payment is pending review | Staff approve it or assign a courier | It is rejected with `409` until the payment is confirmed |
| 10.3 | A pending payment | Staff reject it | The order is cancelled and the payment cannot be decided again |
| 10.4 | A payment decision | It is made | Only staff with `dispatch:assign` may make it, and it is written to the audit log |

---

### Story 11: Zone Delivery Pricing

**As an** administrator,
**I want** to set a fixed delivery price per neighborhood from the dashboard,
**So that** prices do not depend on a distance estimate.

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 11.1 | A pickup and a delivery neighborhood | The fee is computed | The pair rule applies; otherwise the higher of the two zone fees; otherwise the base fee (B2C) or the merchant agreement (B2B) |
| 11.2 | No zone fee is configured | A customer asks for a quote | The flat base fee applies whatever the governorates are |
| 11.3 | Staff with `pricing:edit` | They change a zone fee | The next quote uses it |
| 11.4 | An anonymous caller | Tries to change a zone fee | It is rejected with `401` |

---

### Story 12: External Provider Readiness

**As a** platform owner,
**I want** image storage and SMS to be switched on by configuration,
**So that** the platform keeps working until those accounts exist.

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 12.1 | Any Cloudflare variable is missing | A receipt is submitted | It stays in the database |
| 12.2 | Cloudflare is configured | A receipt is submitted | It is uploaded as a private image and shown through a link that expires |
| 12.3 | The upload fails | A receipt is submitted | The order keeps the receipt in the database |
| 12.4 | No SMS provider adapter is configured | An OTP is requested | The demo behaviour of Story 7.7 applies |

---

### Story 13: Concurrent Updates and Shared Short-Lived State

**As a** platform owner,
**I want** simultaneous requests to never overwrite each other or bypass limits,
**So that** orders stay correct and the API can later run as more than one instance.

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 13.1 | An order whose state changed after it was read | A courier answers, fails or syncs it, or a customer cancels it | The write is refused and the newer state is kept |
| 13.2 | Parallel login or OTP attempts | They exceed the limit | Only the allowed number is evaluated |
| 13.3 | One OTP or reset token | Two requests use it at once | Exactly one succeeds |
| 13.4 | OTP codes, reset tokens and request counters | They are stored | They go through one key-value port that a Redis adapter can implement |

---

### Story 14: Operational Rules (decided by the owner, 2026-12-14)

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 14.1 | A merchant chat message | Any merchant lists messages | Only that merchant's stored messages are returned. There is no staff reply screen |
| 14.2 | A failed delivery | Staff retry it | They choose the same courier, or release it to another courier |
| 14.3 | An order with a confirmed payment | It is cancelled, rejected or returned | A refund request opens: the full amount before pickup, an amount set by finance after pickup |
| 14.4 | Any order | It is created | It is paid in advance by transfer; there is no cash on delivery |
| 14.5 | A parcel that was picked up | Staff assign another courier | It is refused |
| 14.6 | A merchant order still in preparation | It is assigned or accepted | It is refused until the merchant marks it ready |
| 14.7 | An unavailable courier | It is assigned or accepts an order | It is refused |
| 14.8 | A scheduled pickup | An order is submitted | It is rejected; only immediate orders exist |
| 14.9 | A customer order already approved | The customer cancels | A cancellation request is stored for staff to approve or reject |

Changing the delivery address after submission is postponed, which defers AC 3.1 and 3.2 for addresses.

| 14.10 | A payment QR image | An admin has not uploaded one | No code is shown to the customer |

---

### Story 15: Abuse Limits Behind Proxies and Light Payloads

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 15.1 | The API is reached through the hosting proxy | A request is limited per client | The forwarded client address is used, not the proxy's |
| 15.2 | Password guesses for one account from many addresses | They exceed 10 in 15 minutes | The account is locked until the window ends |
| 15.3 | A receipt photo | It is uploaded | It is reduced to about 150 kB or less before sending |
| 15.4 | A list of orders | It is returned | It carries no receipt images; staff load one image when they open an order |

---

### Story 16: Delivery Time Set by Operations

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 16.1 | A new order | Operations approve it or assign a courier | They enter the delivery time in minutes, and it is stored with the moment it was set |
| 16.2 | An order with a delivery time | The customer or the merchant opens it | They see that time and the time left; before it is set they see that Operations will set it |
| 16.3 | The system | It shows a delivery time | It never computes one itself |

---

### Story 17: Merchant Inbox

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 17.1 | A merchant | Sends a message, optionally with an invoice photo | Staff with `support:manage` see it with the merchant's name and are notified at once |
| 17.2 | A message from a merchant | Staff reply | The merchant sees the reply in the same conversation |
| 17.3 | A merchant order with a payment receipt | It is created | Staff are notified at once, as for customer orders |
| 17.4 | A conversation list | It is returned | It carries no photos; one photo loads when it is opened |

---

### Story 18: Weak and Missing Connections

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 18.1 | An order sent twice with the same request id | The server receives both | One order exists and both answers return it |
| 18.2 | A customer or merchant who confirms an order | The connection is missing or times out | The order is kept on the device with its receipt, is sent when the connection returns, and the screen says it has not reached Operations yet |
| 18.3 | A queued order | The server refuses it as invalid | It is not retried; the person sees why and can discard it |
| 18.4 | The connection returns | The app is open | Orders and missed notifications refresh without a manual reload |
| 18.5 | The app opens without a connection | The shell is not reachable | A "no connection" page with a retry button appears |
| 18.6 | An unconfirmed order | The app is closed | The typed fields come back, but never the receipt image |

---

### Story 19: Live Dashboards

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 19.1 | Any signed-in dashboard (admin, operations, courier, merchant, customer) | Anyone changes data through the API | The dashboard reloads its data within seconds without a manual refresh |
| 19.2 | A change to one order | It is announced | Only the customer and the merchant of that order are told, never other accounts |
| 19.3 | A dropped connection | It comes back | Everything missed is reloaded |
| 19.4 | The stream is closed or blocked | Time passes | The dashboard still reloads on a slow timer |

---

### Story 20: Security Audit Hardening

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 20.1 | The web app on its public domain | A page is served | It carries CSP, frame, content-type, referrer and permissions headers |
| 20.2 | An anonymous caller | Asks whether a phone is registered | The answer holds only the phone, `registered` and `hasPassword`, never a name |
| 20.3 | A signed-in user | Signs out on one device | That device's cookie stops working at once; other devices stay signed in |
| 20.4 | A customer | Resets or changes the password, or deactivates the account | Every older session of that customer stops working |
| 20.5 | Production without `CORS_ORIGIN` | A cross-origin request arrives | No cross-origin permission header is sent |
| 20.6 | A staff member | Uploads an ad image | Only PNG, JPEG or WebP data is accepted |
| 20.7 | One account | Opens many live streams | The oldest are closed beyond 5 (30 for staff channels) |
| 20.8 | A new customer password | Is set | It has at least 8 characters; existing shorter passwords still sign in |

---

### Story 21: Money, Ledger, Paging, History and Address Changes

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 21.1 | Any stored amount | It is saved and read | It is an exact decimal with two places; the API returns plain numbers |
| 21.2 | Staff with `refund:approve` | Records a payout to a courier or merchant | Amount, date, note and the staff member are stored and never edited; the balance due is shown |
| 21.3 | A payout larger than the balance due | It is recorded | It is refused |
| 21.4 | Many orders | Staff open the dashboard | Totals cover all orders, the list holds every unfinished order and the latest 50 finished ones, and older ones load on demand |
| 21.5 | A rating or a notification | The server restarts | It is still there |
| 21.6 | A customer who installed the app or allowed notifications | Something happens while the app is closed | The device shows a notification that holds no personal data beyond the message itself |
| 21.7 | A customer with an order that Operations has not approved | Changes the pickup or delivery address | The order takes the new addresses and staff are told; if the fee would change the change is refused |
| 21.8 | An order that is approved or later | The customer tries to change the address | It is refused |

---

### Story 22: Images on Cloudflare R2

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 22.1 | A private bucket | An image is shown | The link is signed with AWS Signature V4 and expires |
| 22.2 | Any of the four R2 variables is missing | An image is uploaded | It is stored as before and nothing is sent to R2 |
| 22.3 | R2 is configured | A receipt, invoice photo, ad or payment QR is uploaded | The object goes to R2 and the database holds only its address |
| 22.4 | A stored R2 address | It is returned to an allowed reader | It is signed; other values pass through unchanged |
| 22.5 | R2 refuses or is unreachable | An image is uploaded | The image stays in the database and the failure is logged |

---

### Story 23: Totals Counted by the Database

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 23.1 | Many orders | The dashboard or a payout needs totals | The database returns grouped counts, not one row per order |
| 23.2 | The same orders | Totals are computed from the groups | They equal an order-by-order calculation, including per-order rounding |

---

### Story 24: Profile Photo

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 24.1 | A signed-in customer | Chooses a photo | The device crops and compresses it to a 256 pixel JPEG before upload |
| 24.2 | An upload that is not a small PNG, JPEG or WebP | It reaches the server | It is refused |
| 24.3 | A stored photo | It is replaced, removed or the account is deactivated | The old object is deleted; only its owner can read or change it |

---

### Story 25: One Order Shown Once to a Courier

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 25.1 | An order already assigned to a courier | Staff assign it to the same courier again, including two requests at once | It is refused; the courier's answer is kept and no new notice or history entry is created |
| 25.2 | An order assigned to another courier, or one the courier declined | Staff assign it | The assignment works as before |
| 25.3 | An assignment the courier has not answered | The courier opens the home screen | The order appears once, in the list awaiting approval, not also as the active parcel |

---

### Story 26: Staff Record the Delivery Stage

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 26.1 | An assigned order whose courier has no connection | Staff with dispatch permission record a later stage | The order moves to it, the history and audit log say staff did it, and the customer is notified |
| 26.2 | A stage that is earlier or the same, an unassigned order, or a delivered one | Staff try to record it | It is refused |
| 26.3 | A failed delivery | Staff record it | A reason is required |
| 26.4 | A courier who reconnects and sends a stage already recorded | It reaches the server | It is not applied, nobody is notified, and the courier's screen refreshes |
| 26.5 | A courier without a connection | They press a stage button | They are told it was not saved and to call operations |

---

### Story 27: Courier Reports Reach Staff

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 27.1 | A courier | Sends a maintenance report or a leave or shift-change request | Operations and Admin are notified and see it in a couriers section |
| 27.2 | An open item | Staff with dispatch permission close, approve or reject it | It changes once, is audited, and the courier is notified |

---

### Story 28: Customer Rates a Delivery

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 28.1 | A delivered order | Its signed-in owner rates the service and the courier from 1 to 5 | Both are saved; the app asks once |
| 28.2 | An order that is not delivered, or someone who is not the owner | A rating is sent | It is refused |
| 28.3 | A rated order | Operations or Admin view completed orders | They see both ratings and the comment; couriers see no ratings |

---

### Story 29: Couriers Section for Staff

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 29.1 | Signed-in staff | Open the couriers section for a day, month or year in Gaza time | They see each courier's deliveries, failures, earnings, average rating and comments, best rated first |
| 29.2 | A period | The top figures are shown | They name the best rated and the busiest courier of that period |
| 29.3 | The same section | Staff scroll down | Courier reports and leave requests are there (Story 27) |

---

### Story 30: Several Parcels in One Merchant Order

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 30.1 | A merchant with 2 to 20 parcels for different people | They submit them with one transfer receipt | Each becomes its own order with its own tracking number, courier and stages |
| 30.2 | Any parcel in the set is invalid | They submit | None is stored and the message names the parcel |
| 30.3 | The areas are chosen | The form is shown | The merchant sees the total to transfer |
| 30.4 | A shared receipt | Staff confirm or reject it | The decision applies to every parcel it covers, and they see the count and total first |
| 30.6 | A merchant creating an order | They choose a transfer method | BATKA's account for that method is shown with a copy button, or a warning when staff have not set it |
| 30.5 | A merchant order for any recipient | The courier or staff read it | The sender is the store (its name and the pickup phone it gave), and the recipient is the person receiving |

---

### Story 31: Staff Order Board

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 31.1 | Customer and merchant orders | Operations or Admin open the orders | They are in separate tabs, each showing how many wait for staff |
| 31.2 | An order | It is shown | Its stage is visible and one primary button offers the next step: review payment, approve, assign or change courier, record stage |
| 31.3 | Assigning a courier | Staff open the chooser | Free couriers come first, with their zone and current load, and the fee is optional |

---

### Story 32: Trusted Client Address

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 32.1 | A request that carries the edge secret | Limits are applied | The forwarded client address is used |
| 32.2 | A request without the edge secret, sent straight to the API | It names any address in `X-Forwarded-For` | The name is ignored and the request counts in one shared bucket for direct callers |
| 32.3 | No edge secret is configured | Limits are applied | The forwarded address is used, as before, so local runs and tests work |

---

### Story 33: Optional Delivery Photo

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 33.1 | A courier confirming a delivery | They choose not to take a photo | The delivery is confirmed as before |
| 33.2 | A courier confirming a delivery | They attach a photo | It is compressed on the device, stored with the order, and the delivery is confirmed |
| 33.3 | A delivered order | Only its own courier sends a photo, once | Any other courier, or an order not yet delivered, or a second photo, is refused |
| 33.4 | A delivered order with a photo | Operations or Admin open it | They can view the photo; customers and merchants cannot |
| 33.5 | The photo fails to upload | The delivery was already confirmed | The courier is told the delivery is saved but the photo is not |

---

### Story 34: Branded Launch Without a Dark Flash

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 34.1 | The app is opened from the home screen of an iPhone | The system shows its start screen | It is the brand blue with the logo, for every common iPhone size, never black or blank |
| 34.2 | The app is opened on Android | The system shows its start screen | Its colour is the brand blue, matching the loading screen that follows |
| 34.3 | The page has not run its scripts yet | The browser paints | The page is brand blue and does not follow a dark system theme |
| 34.4 | The app was opened once before | It is opened again, even with a weak connection | The logo and the app files come from the phone, without waiting for the server |
| 34.5 | A logo or an app file is updated | The app is opened | The new logo is shown from the next open, and app files are never stale because their names change with their content |

---

### Story 35: Courier Deductions For Damaged Parcels

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 35.1 | An order that has a courier | Operations or Admin record a deduction with a reason (damaged, lost, other), an amount and a note | The entry is stored with the order, the courier and the staff member, and the courier is notified |
| 35.2 | A deduction is recorded | Balances are computed | The courier's balance due is what was earned minus deductions minus payouts, in the wallet, the couriers list and the payout limit |
| 35.3 | A deduction is larger than the current balance | It is recorded | It is accepted and carries forward, so later earnings repay it; the balance due never shows below zero |
| 35.4 | An order without a courier, an amount of zero or less, or a missing note | A deduction is attempted | It is refused |
| 35.5 | A courier opens the wallet | They have deductions | They see each one with the parcel, reason, note, amount and date, and their earnings net of deductions |
| 35.6 | A deduction was entered by mistake | Staff void it with the same permission | It stops counting, stays visible as voided, and cannot be voided twice |
| 35.7 | A courier or any other role | They call the staff routes | They are refused |

---

### Story 36: Remember Login For Merchants, Couriers, Operations And Admin

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 36.1 | The login form of a merchant, courier, operations or admin portal | It is shown | It has a "stay signed in" switch that is on by default for merchants and couriers and off for staff |
| 36.2 | The switch is on | They sign in | The session lasts 30 days for merchants and couriers and 7 days for operations and admin; without it, 12 hours as before |
| 36.3 | A signed-in portal is reopened or reloaded within the session | The app starts | The server confirms the session and the user lands in the portal without typing credentials |
| 36.4 | The session is expired, revoked, or the account is disabled | The app starts | The user sees the login form and nothing remembered stays |
| 36.5 | A user signs out, or a password change signs out all devices | The session is revoked | The remembered state is removed and revocation lasts as long as the longest session |
| 36.6 | The remembered state in the phone | It is read | It holds no password or token, only the display data of the signed-in account |

---

### Story 37: Discount Codes At Checkout

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 37.1 | Operations or Admin | They create a code with a percentage or a fixed amount, and optionally a cap, a minimum fee, an expiry, a total use limit and a per-customer limit | The code is stored in upper case, unique, and listed with how many times it was used |
| 37.2 | A customer at checkout | They enter a valid code | The price shows the original fee, the discount and the amount to pay, and the transfer amount is the discounted fee |
| 37.3 | A code is unknown, switched off, expired, used up, already used by the customer, or the fee is below its minimum | It is entered | It is refused with a reason in Arabic and the price is unchanged |
| 37.4 | A customer sends a price with the order | The order is created | The server recalculates the fee and the discount itself, so a client cannot lower the price |
| 37.5 | Two orders race for the last use of a code | Both are created | Only one gets the discount; the other is refused |
| 37.6 | An order is created with a code | It is stored | The code and the amount taken off are kept with the order |
| 37.7 | An order with a discount is dispatched | The courier's share is set | It is based on the full price, so the discount is paid by the platform, not the courier |
| 37.8 | Staff switch a code off | A customer enters it | It is refused; orders that already used it are unchanged |
| 37.9 | A customer or courier | They call the staff routes | They are refused |
| 37.10 | An order fails after a use was counted | The failure happens | The use is given back |

---

### Story 38: Dashboards Fit Every Screen

| ID | Given | When | Then |
| :--- | :--- | :--- | :--- |
| 38.1 | The merchant, operations or admin dashboard on a phone, tablet or desktop | It is opened | Nothing overflows the screen sideways except tables, which scroll inside their own frame |
| 38.2 | Any button in these dashboards | It is shown | Buttons of the same size have the same height and padding, and are never squeezed narrower than their text |
| 38.3 | A row of buttons or fields that does not fit | The screen is narrow | It continues on the next line |
| 38.4 | The header of a dashboard on a small screen | It is shown | The title shrinks, the subtitle is hidden and the header actions wrap |
| 38.5 | A dialog on a small phone | It is opened | It fits inside the screen with a margin, and its buttons wrap |
| 38.6 | The customer and courier apps | They are used | They are unchanged |
