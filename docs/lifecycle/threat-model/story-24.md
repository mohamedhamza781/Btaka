# Threat Model: Story 24 (Profile Photo)

## 1. Scope & Protected Assets

- A customer's photo and the storage bucket.

## 2. STRIDE Analysis & Mitigations

| Threat Category | Potential Attack Vector | Control / Mitigation | Verification Test |
| :--- | :--- | :--- | :--- |
| **Spoofing** | A caller changes another customer's photo. | The account comes from the session; no id is accepted. | `ac_24_1` |
| **Tampering** | Active content is uploaded as an image. | Only PNG, JPEG and WebP data is accepted; SVG is refused. | `ac_24_2` |
| **Repudiation** | Not applicable. | - | - |
| **Information Disclosure** | The photo is read by others or survives deactivation. | Private bucket with expiring links; only the owner's route returns it; removed on deactivation. | `ac_24_3` |
| **Denial of Service** | Large or repeated uploads fill storage. | 90,000 character limit, 10 per minute, replaced objects are deleted. | `ac_24_2` |
| **Elevation of Privilege** | Not applicable. | - | - |

## 3. Residual Risks

- The server trusts the declared image type; a browser shows a mislabeled file as a broken image.
