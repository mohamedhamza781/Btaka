# Threat Model: Story 21 (Money, Ledger, Paging, History and Address Changes)

## 1. Scope & Protected Assets

- Amounts owed and paid, order addresses, ratings, notification text and push subscriptions.

## 2. STRIDE Analysis & Mitigations

| Threat Category | Potential Attack Vector | Control / Mitigation | Verification Test |
| :--- | :--- | :--- | :--- |
| **Spoofing** | A caller subscribes to another account's notifications. | The account comes from the signed-in session, never from the request. | Story 7 tests |
| **Tampering** | A payout is recorded twice or above the balance; an address moves after approval. | Serializable transaction for payouts; conditional write on the approval state for addresses; ledger rows are only inserted. | `ac_21_3`, `ac_21_8` |
| **Repudiation** | A clerk denies a payout. | Each row stores the staff member and time, and an audit entry is written. | `ac_21_2` |
| **Information Disclosure** | Notifications keep arriving on a shared or lost device. | Signing out unsubscribes; password change and deactivation remove the account's subscriptions. | `ac_21_6` |
| **Denial of Service** | Thousands of finished orders slow the dashboard. | Only unfinished orders and one page of finished ones are listed. | `ac_21_4` |
| **Elevation of Privilege** | A stored push endpoint makes the server call an internal address. | Only HTTPS endpoints of the browser vendors' push services are accepted. | `ac_21_6` |

## 3. Residual Risks

- A session that simply expires leaves its push subscription until sign-out, deactivation or removal by the push service.
- Totals are still summed in the application from a few columns of every order.
- The migrations and database queries of this story were not exercised against a live PostgreSQL before deployment.
