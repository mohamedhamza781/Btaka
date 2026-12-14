# Threat Model: Story 15 (Abuse Limits and Payload Size)

## 1. Scope & Protected Assets

- Staff, merchant, courier and customer accounts; receipt images.

## 2. STRIDE Analysis & Mitigations

| Threat Category | Potential Attack Vector | Control / Mitigation | Verification Test |
| :--- | :--- | :--- | :--- |
| **Spoofing** | A direct caller forges the forwarded address to get more guesses. | A per-account limit that no header can change. | `ac_15_2` |
| **Tampering** | Not applicable. | - | - |
| **Repudiation** | Not applicable. | - | - |
| **Information Disclosure** | Receipt images copied into every list response. | Images are returned only by a staff endpoint, one order at a time. | `ac_15_4` |
| **Denial of Service** | Large list responses on a weak network. | No images in lists; smaller uploads. | `ac_15_4` |
| **Elevation of Privilege** | A non-staff caller reads a receipt. | The endpoint needs a staff session. | `ac_15_4` |

## 3. Residual Risks

- Someone who knows an account name can lock it for 15 minutes.
- A caller that bypasses Vercel can still forge its address for the per-address limits.
