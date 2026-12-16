# Threat Model: Story 31 (Staff Order Board)

| Threat | Mitigation |
| :--- | :--- |
| The new screen offers actions a user may not take | Buttons follow the dispatch permission, and the server still checks every request |
| A double click repeats an action | Buttons are disabled while sending, and the server writes are conditional |
