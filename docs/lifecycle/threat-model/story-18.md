# Threat Model: Story 18 (Weak and Missing Connections)

## 1. Scope & Protected Assets

- Orders and receipt photos kept on a device; the integrity of order creation.

## 2. STRIDE Analysis & Mitigations

| Threat Category | Potential Attack Vector | Control / Mitigation | Verification Test |
| :--- | :--- | :--- | :--- |
| **Spoofing** | Replaying someone else's request id to read their order. | The key includes the signed-in customer or the merchant; ids are random. | `ac_18_1` |
| **Tampering** | The same order submitted twice creates two charges. | One key per order is claimed before work starts. | `ac_18_1` |
| **Repudiation** | A customer thinks an order was sent when it was not. | The screen says it is only saved on the device, and queued orders are listed. | UI review |
| **Information Disclosure** | A shared phone keeps a queued order and its receipt. | They are deleted when sent or discarded; unconfirmed drafts never store the image. | `ac_18_6` |
| **Denial of Service** | A queue retries forever against a refusal. | Refusals stop retrying; only network faults and busy answers retry. | `ac_18_3` |
| **Elevation of Privilege** | Not applicable. | - | - |

## 3. Residual Risks

- A queued order sits in the browser's storage until sent; clearing site data loses it.
- An order is only created with a connection, so offline use is not complete.
