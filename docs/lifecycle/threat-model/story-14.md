# Threat Model: Story 14 (Operational Rules)

## 1. Scope & Protected Assets

- Merchant messages, refund requests, cancellation requests, courier assignment.

## 2. STRIDE Analysis & Mitigations

| Threat Category | Potential Attack Vector | Control / Mitigation | Verification Test |
| :--- | :--- | :--- | :--- |
| **Spoofing** | A request names another merchant or customer. | Identity comes from the session. | `ac_14_1` |
| **Tampering** | A refund is decided twice or exceeds what was paid. | Decided once, conditionally, and capped at the paid amount. | `ac_14_3` |
| **Repudiation** | Staff deny a refund or cancellation decision. | Both are written to the audit log. | Code review |
| **Information Disclosure** | A merchant reads other merchants' messages. | Messages are stored and queried per merchant. | `ac_14_1` |
| **Denial of Service** | Repeated cancellation requests. | One request per order. | `ac_14_9` |
| **Elevation of Privilege** | Staff without permission decide refunds. | `refund:approve` and `dispatch:assign` are required. | Story 7 tests |

## 3. Residual Risks

- Refunds are recorded only; the money is transferred by hand.
- Staff have no screen that shows merchant messages.
