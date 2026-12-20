# Threat Model: Story 37 (Discount Codes)

| Threat | Mitigation |
| :--- | :--- |
| A client lowers the price itself | The fee and the discount are calculated on the server from the code; the client sends only the code |
| Guessing codes | The quote route is rate limited, codes are 3+ characters chosen by staff, and every refusal gives the same kind of answer |
| One code used many times at once | The use is counted atomically (serializable transaction) before the order is saved, with a total limit and a per-customer limit |
| A guest bypasses the per-customer limit with a new account | Guests are counted by the sender's phone number; accounts by their id |
| A discount drives the fee below zero | The discount is never more than the fee, and a cap can be set |
| A customer creates codes | Staff routes need the dispatch permission and a staff session |
| A cancelled or failed order keeps the use | A failed order gives the use back; cancelled orders keep it by design so a code cannot be reused by cancelling |
| Courier pay drops with the discount | The courier's share is fixed from the full price at creation |
| Untraceable changes | Creating, enabling and disabling a code are written to the audit log with the staff member |
