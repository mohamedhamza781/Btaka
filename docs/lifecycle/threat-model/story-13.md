# Threat Model: Story 13 (Concurrent Updates and Shared State)

## 1. Scope & Protected Assets

- Order status, OTP codes, reset tokens, attempt counters.

## 2. STRIDE Analysis & Mitigations

| Threat Category | Potential Attack Vector | Control / Mitigation | Verification Test |
| :--- | :--- | :--- | :--- |
| **Spoofing** | Parallel password or OTP guesses pass the limit check together. | Attempts are counted atomically before they are evaluated. | `ac_13_2` |
| **Tampering** | A stale request overwrites a newer order state. | Writes are conditional on the state they were based on. | `ac_13_1` |
| **Repudiation** | A refused assignment is recorded as done. | The audit entry is written only after the conditional write succeeds. | `ac_13_1` |
| **Information Disclosure** | Shared store exposed on a network. | Use a private address and TLS or a password for Redis. | Deployment review |
| **Denial of Service** | Counter keys grow without bound. | Every key expires. | `ac_13_4` |
| **Elevation of Privilege** | A single-use token is redeemed twice. | Compare-and-delete in one step. | `ac_13_3` |

## 3. Residual Risks

- While Redis is unreachable, limits and codes fall back to process memory, so counters restart.
- The Redis adapter is exercised against a live server only, not in the test suite.
- Notifications are still delivered only by the instance that created them.
- The conditional writes are tested with stubs, not against a real database under load.
