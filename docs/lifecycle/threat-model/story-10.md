# Threat Model: Stories 10-12 (Payment Review, Zone Pricing, External Providers)

## 1. Scope & Protected Assets

- Transfer receipt images, payment status, delivery prices.
- Cloudflare and SMS provider credentials.

## 2. STRIDE Analysis & Mitigations

| Threat Category | Potential Attack Vector | Control / Mitigation | Verification Test |
| :--- | :--- | :--- | :--- |
| **Spoofing** | An anonymous caller marks an order as paid. | Staff session and `dispatch:assign` required. | `ac_10_4` |
| **Tampering** | Order is dispatched before the transfer is verified. | Approval and assignment are blocked while payment is not confirmed. | `ac_10_2` |
| **Repudiation** | A staff member denies confirming a payment. | Reviewer and time are stored and written to the audit log. | `ac_10_4` |
| **Information Disclosure** | Receipt links are guessed or shared; a remote link tracks the staff browser. | Private images with expiring signed links; only uploaded images are accepted. | `ac_10_1`, `ac_12_2` |
| **Denial of Service** | Large or repeated uploads. | 2 MB limit per receipt, existing body limits and order rate limit, upload timeout. | Story 9 tests |
| **Elevation of Privilege** | A customer changes delivery prices. | Zone endpoints need `pricing:edit`; the server computes every fee. | `ac_11_4` |

## 3. Residual Risks

- A receipt image can be forged or reused. Staff must compare it with the bank or wallet statement before confirming.
- A rejected or cancelled order with money already received needs a manual refund.
- The Cloudflare adapter is tested with a stubbed network only until a real account exists.
- No SMS provider adapter exists yet.
