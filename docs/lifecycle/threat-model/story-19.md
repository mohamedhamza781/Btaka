# Threat Model: Story 19 (Live Dashboards)

## 1. Scope & Protected Assets

- Which accounts learn that an order changed; the open streams themselves.

## 2. STRIDE Analysis & Mitigations

| Threat Category | Potential Attack Vector | Control / Mitigation | Verification Test |
| :--- | :--- | :--- | :--- |
| **Spoofing** | A caller opens another merchant's or customer's stream. | The target is the signed-in session, never a parameter. | `ac_19_2` |
| **Tampering** | Not applicable: the signal carries no data. | A refresh signal holds no order details. | - |
| **Repudiation** | Not applicable. | - | - |
| **Information Disclosure** | A refresh hints that another account's order changed. | Customer and merchant signals are delivered only to the order's own accounts. | `ac_19_2` |
| **Denial of Service** | Many open streams, or a storm of refreshes. | Clients wait before reloading and merge bursts into one reload; a stream needs a session. | `ac_19_3` |
| **Elevation of Privilege** | An anonymous visitor opens a staff stream. | Streams require a session of that role. | Story 7 tests |

## 3. Residual Risks

- Streams live in one server process. A second instance needs a shared channel (Redis) before it is added.
- A change announces to every staff member and courier, so many users mean many reloads.
