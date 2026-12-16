# Threat Model: Story 25 (One Order Shown Once to a Courier)

| Threat | Mitigation |
| :--- | :--- |
| A double click or two staff members assign the same courier at once | The write is conditional: it matches only if the order is not already assigned to that courier |
| A repeated assignment resets an accepted order to pending | The same condition refuses it, so the courier's answer is kept |
| Repeated notices and history entries flood the courier | Both happen only after a successful write |
