# Threat Model: Story 27 (Courier Reports Reach Staff)

| Threat | Mitigation |
| :--- | :--- |
| Someone who is not staff reads or decides requests | Staff session for reads, dispatch permission for decisions |
| Two staff decide the same request | The write matches only an open request |
| A decision cannot be traced | Each decision is audited with the actor |
