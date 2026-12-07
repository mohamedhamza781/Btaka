# Threat Model: Story 2 (B2B Merchant Portal & Readiness Workflow)

> **Threat Model Standard:** STRIDE Analysis for Merchant Accounts, Agreement Pricing & Order Isolation.

---

## 1. Scope & Protected Assets

- **Asset 1:** Merchant single-account credentials and session tokens.
- **Asset 2:** Custom `MerchantAgreement` pricing rates and fee-payer responsibility rules.
- **Asset 3:** Merchant customer/recipient order data and readiness timestamps.

---

## 2. STRIDE Analysis & Mitigations

| Threat Category | Potential Attack Vector | Control / Mitigation | Verification Test |
| :--- | :--- | :--- | :--- |
| **Spoofing** | Self-registration abuse to create unauthorized merchant accounts. | Merchant accounts can ONLY be provisioned by authorized Admin staff (`merchant:create`); public merchant signup is disabled. | `ac_2_admin_provisioned_only` |
| **Tampering** | Merchant attempts to modify `expectedReadyAt` after order submission or alter agreement pricing. | Domain service rejects post-submission `expectedReadyAt` mutations from Merchant role; pricing is resolved server-side from `MerchantAgreement`. | `ac_2_2` |
| **Repudiation** | Merchant disputes when a parcel was marked "Ready for Pickup". | Record server UTC timestamp and merchant actor ID when `READY_FOR_PICKUP` is triggered. | `ac_2_3` |
| **Information Disclosure** | Merchant A queries Merchant B's orders or customer phone numbers via IDOR. | Every merchant query scopes strictly by `authenticatedMerchantId` from session; cross-merchant access returns `NotFound` / `Forbidden`. | `ac_2_tenant_isolation` |
| **Information Disclosure** | Merchant views internal Admin notes or full chronological courier audit details. | `MerchantOrderView` projection exposes only current `OrderStatus`, readiness state, and assigned courier name + phone (`ac_2_4`). | `ac_2_4` |
| **Denial of Service** | Merchant submits malformed bulk payloads to overload dispatch queue. | Single-order creation endpoint with strict schema validation; bulk Excel upload is disabled in MVP. | `ac_2_1` |
| **Elevation of Privilege** | Merchant attempts to assign couriers or approve their own refunds. | RBAC enforces strict separation between `MERCHANT` and `ADMIN` roles; refund requests always enter `PENDING_REVIEW`. | `ac_5_1` |
