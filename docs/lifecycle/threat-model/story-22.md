# Threat Model: Story 22 (Images on Cloudflare R2)

## 1. Scope & Protected Assets

- Transfer receipts and invoice photos (personal and financial data), ads, the payment QR and the R2 keys.

## 2. STRIDE Analysis & Mitigations

| Threat Category | Potential Attack Vector | Control / Mitigation | Verification Test |
| :--- | :--- | :--- | :--- |
| **Spoofing** | A caller fetches an object directly. | The bucket is private; only signed links work. | `npm run r2:check` |
| **Tampering** | A crafted value makes the server sign another address. | Only addresses under the configured bucket are signed; customers may upload image data only. | `ac_22_4` |
| **Repudiation** | Not applicable. | - | - |
| **Information Disclosure** | A signed link is forwarded, or a key leaks. | Links last at most two hours and are handed only to readers the routes already allow; keys live in server variables. | `ac_22_4` |
| **Denial of Service** | R2 is down during an order. | The image stays in the database and the order continues. | `ac_22_5` |
| **Elevation of Privilege** | A leaked key reaches the rest of the Cloudflare account. | The token is scoped to Object Read and Write on this bucket only. | Setup step |

## 3. Residual Risks

- Anyone holding a signed link can open the image until it expires.
- Replaced or deleted ads and QR images are not removed from the bucket.
- Images uploaded before R2 was configured stay in the database.
