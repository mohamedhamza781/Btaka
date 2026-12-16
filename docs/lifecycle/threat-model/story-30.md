# Threat Model: Story 30 (Several Parcels in One Merchant Order)

| Threat | Mitigation |
| :--- | :--- |
| A transfer covers less than the parcels | The server prices every parcel; staff see the count and total beside the receipt |
| A half-stored set after a failure or retry | One transaction, and a request id that makes a retry return the first result |
| Oversized requests | At most 20 parcels; fields are length-limited |
| A merchant sends under another store's name | The sender name comes from the agreement of the session's merchant, never from the request |
| A merchant reads or creates for another merchant | The merchant id comes from the session |
