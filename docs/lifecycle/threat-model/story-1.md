# Threat Model: Story 1 (B2C Order Creation, Pricing & Electronic Payment)

> **Threat Model Standard:** STRIDE Analysis for Guest/Customer Orders, Pricing Integrity & Payment Gating.

---

## 1. Scope & Protected Assets

- **Asset 1:** Order financial state (`CREATED` -> `AWAITING_COURIER_ASSIGNMENT`) and Payment Transaction records.
- **Asset 2:** Dynamic pricing rules and quoted delivery fee integrity.
- **Asset 3:** Sender and recipient PII (names, phone numbers, detailed Gaza addresses).
- **Asset 4:** Guest order tracking access tokens / verification mechanism.

---

## 2. STRIDE Analysis & Mitigations

| Threat Category | Potential Attack Vector | Control / Mitigation | Verification Test |
| :--- | :--- | :--- | :--- |
| **Spoofing** | Unauthorized user guesses a sequential `trackingNumber` to view a guest order's sender/recipient PII. | Guest order lookup requires both `trackingNumber` and a cryptographic guest access token or phone-based verification; no public unauthenticated tracking links. | `ac_1_guest_tracking_auth` |
| **Tampering** | Client tampers with the delivery fee in the checkout request payload to pay less than the quoted price. | Server recalculates `PricingQuote` from authoritative Admin rules and binds `quoteId` + server-computed amount to the `PaymentTransaction`; client-submitted fees are ignored. | `ac_1_server_side_pricing` |
| **Tampering** | Attacker replays or spoofs a payment gateway webhook to mark an unpaid order as `AWAITING_COURIER_ASSIGNMENT`. | `PaymentGatewayPort` adapters verify webhook cryptographic signatures/HMAC and cross-check transaction amount and currency before transitioning state. | `ac_1_payment_gate_integrity` |
| **Repudiation** | Customer disputes whether an order was confirmed or priced fairly before payment. | Persist `PricingQuote` snapshot and payment timestamp in immutable order records; show short in-platform receipt. | `ac_1_2` |
| **Information Disclosure** | Sender/recipient phone numbers or addresses leak into application logs or error responses. | PII redaction in `Logger` (log `orderId`/`customerId` only, never phone numbers or addresses). | `pii_redaction_test` |
| **Denial of Service** | Bot floods guest order creation endpoint during normal operation or while orders are paused. | Enforce rate limiting on guest endpoints and short-circuit immediately when Admin pause flag is active (`ac_1_4`). | `ac_1_4` |
| **Elevation of Privilege** | Guest user attempts to access registered-only saved addresses or another customer's order history. | Strict ownership check (`actor.customerId === order.customerId`) on all order read/list endpoints. | `ac_1_ownership_guard` |
