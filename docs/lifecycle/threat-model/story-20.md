# Threat Model: Story 20 (Security Audit Hardening)

## 1. Scope & Protected Assets

- Customer identity data, signed session cookies, the public web shell and live streams.

## 2. STRIDE Analysis & Mitigations

| Threat Category | Potential Attack Vector | Control / Mitigation | Verification Test |
| :--- | :--- | :--- | :--- |
| **Spoofing** | A stolen cookie is reused after the owner signed out or changed the password. | Each cookie has a session id and issue time; logout revokes the id, a password change or deactivation revokes everything issued before it. Markers live in the shared key-value store. | `ac_7_9`, `ac_7_10` |
| **Tampering** | A stored ad image carries active content. | Only PNG, JPEG and WebP data URLs are accepted. | Story 12 tests |
| **Repudiation** | Not applicable. | - | - |
| **Information Disclosure** | Phone enumeration returns the owner's name; the shell can be framed or leak referrers. | The name is removed from the response; the web shell sends CSP, X-Frame-Options, nosniff, Referrer-Policy and Permissions-Policy. | `ac_7_8`, CSP page check |
| **Denial of Service** | One account opens unlimited live streams. | Per-account stream cap; oldest streams close first. | Manual |
| **Elevation of Privilege** | A foreign website calls the API from a browser. | Production sends no CORS header unless `CORS_ORIGIN` is set; cookies are SameSite=Lax. | Manual |

## 3. Residual Risks

- The client address still comes from `X-Forwarded-For` and can be spoofed on the direct hosting URL (a shared secret or an edge proxy is a separate decision).
- Phone enumeration through the `registered` flag remains, limited only by rate limits.
- The admin overview loads all orders; it needs database-side aggregation before volume grows.
- Staff accounts have no second factor.
