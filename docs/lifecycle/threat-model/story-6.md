# Threat Model: Story 6 (Transfer Receipt Verification & Scheduled Intake Blackout)

> **Threat Model Standard:** STRIDE Analysis for Payment Receipt Uploads & Scheduled Intake Controls.

---

## 1. Scope & Protected Assets

- **Asset 1:** `PaymentTransaction.receiptUrl` transfer proof images submitted by customers and merchants.
- **Asset 2:** `OperationsConfig` intake and blackout schedule fields (`acceptingOrders`, `blackoutEnabled`, `blackoutStart`, `blackoutEnd`, `pauseMessageAr`).

---

## 2. STRIDE Analysis & Mitigations

| Threat Category | Potential Attack Vector | Control / Mitigation | Verification Test |
| :--- | :--- | :--- | :--- |
| **Spoofing** | Unauthenticated user attempts to modify the intake blackout schedule. | Only Admin / Operations routes (`/api/admin/intake`) mutate `OperationsConfig`, and `HH:mm` format is strictly validated. | `ac_6_blackout_validation` |
| **Tampering** | Malicious actor submits non-image data URI (e.g., `text/html` or `image/svg+xml` with script) or oversized payload as `receiptUrl`. | Validate `receiptUrl` prefix (`data:image/png;`, `data:image/jpeg;`, `data:image/webp;`, or `https://`) and enforce max payload size before persisting/rendering; render exclusively inside `<img>` tags. | `ac_6_receipt_sanitization` |
| **Repudiation** | Customer or merchant claims they paid without uploading a valid transfer receipt. | Receipt image is linked 1:1 with `PaymentTransaction` and displayed alongside `transactionId`, `method`, and `amount` in Admin and Operations dashboards. | `ac_6_receipt_propagation` |
| **Information Disclosure** | Unauthorized party accesses another customer's receipt image. | Receipt images are exposed only on privileged Admin/Operations overview endpoints and the owning order receipt. | `ac_6_receipt_propagation` |
| **Denial of Service** | Oversized multi-megabyte receipt images bloat database storage and overview payloads. | Client resizes/compresses uploaded images and server rejects `receiptUrl` exceeding size limit. | `ac_6_receipt_sanitization` |
| **Elevation of Privilege** | Client-side UI bypasses blackout banner by calling `/api/b2c/orders` or `/api/b2b/orders` directly during blackout hours. | Server-side `operations.isAcceptingOrders()` enforces both manual pause and scheduled blackout window on every quote and order creation request. | `ac_6_blackout_enforcement` |
