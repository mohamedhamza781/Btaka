# Threat Model: Story 7 (Authentication and Access Control)

## 1. Scope & Protected Assets

- Staff, merchant, courier and customer accounts and passwords.
- Orders, addresses, phone numbers and payment receipts.
- Pricing, payment settings and financial actions.

## 2. STRIDE Analysis & Mitigations

| Threat Category | Potential Attack Vector | Control / Mitigation | Verification Test |
| :--- | :--- | :--- | :--- |
| **Spoofing** | Login with a known email and any password; password guessing. | scrypt verification, per-identifier rate limit, signed expiring session. | `ac_7_1` |
| **Tampering** | Forged session cookie; cross-site form submission. | HMAC-SHA256 signature, `SameSite=Lax`, `HttpOnly`. | `ac_7_2` |
| **Repudiation** | Privileged action attributed to another staff member. | Audit actor is taken from the session, never from the request body. | `ac_7_4` |
| **Information Disclosure** | Listing orders or notifications of other accounts; password hashes in API responses. | Session-scoped queries; hashes stripped from responses. | `ac_7_3` |
| **Denial of Service** | Lockout of a victim by repeated failures. | Limit is keyed by identifier and client address and expires. | `ac_7_1` |
| **Elevation of Privilege** | Staff without permission manages staff or grants themselves permissions. | Per-route permission check; self-modification refused. | `ac_7_4` |

## 3. Residual Risks

- No SMS provider exists, so real OTP delivery is not available. Demo OTP must stay disabled for real users.
- Rate limiting and sessions are per process; revocation is by account deactivation.
- Customer-channel notifications are broadcast to all signed-in customers.
