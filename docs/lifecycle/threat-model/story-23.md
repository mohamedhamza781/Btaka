# Threat Model: Story 23 (Totals Counted by the Database)

## 1. Scope & Protected Assets

- Amounts owed to couriers and merchants and the figures staff act on.

## 2. STRIDE Analysis & Mitigations

| Threat Category | Potential Attack Vector | Control / Mitigation | Verification Test |
| :--- | :--- | :--- | :--- |
| **Spoofing** | Not applicable: no new entry point. | - | - |
| **Tampering** | Grouping changes a balance by rounding differently. | Each group shares one fee and is rounded per order before multiplying. | `ac_23_2` |
| **Repudiation** | Not applicable. | - | - |
| **Information Disclosure** | Not applicable: the same staff routes answer. | - | - |
| **Denial of Service** | A large order table exhausts memory on the dashboard. | The database returns one row per distinct combination. | `ac_23_1` |
| **Elevation of Privilege** | Not applicable. | - | - |

## 3. Residual Risks

- The queries were not run against a live PostgreSQL before deployment.
