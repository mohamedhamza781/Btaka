# Threat Model: Story 26 (Staff Record the Delivery Stage)

| Threat | Mitigation |
| :--- | :--- |
| Anyone without authority closes an order | Staff session and the dispatch permission are required |
| Staff close an order by mistake or dishonestly | Forward-only stages, a warning before delivery, and an audit entry with the actor and previous status |
| Staff and courier update the same order at once | The write is conditional on the status and courier that were read |
| A stale courier update notifies the customer wrongly | Notices are sent only for updates that were applied |
| A copy of customers' details stays on a courier's phone | The offline copy is no longer written, and the old one is removed |
