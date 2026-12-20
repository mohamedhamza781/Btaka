# Threat Model: Story 35 (Courier Deductions)

| Threat | Mitigation |
| :--- | :--- |
| A courier records or removes their own deduction | The routes are staff-only and need the dispatch permission; couriers can only read their own wallet |
| A deduction is charged to the wrong courier | The courier is taken from the order, never from the request |
| A mistaken or hidden deduction | Entries are never edited or deleted; a void keeps the entry, who voided it and when |
| Two staff void the same entry | The void is a conditional update that succeeds only once |
| A balance is changed without a trace | Every record and void is written to the audit log with the staff member |
| Another courier reads someone's deductions | The wallet is built only from the signed-in courier's id |
| Abusive amounts | Amount must be positive and capped; the note is required and length-limited |
