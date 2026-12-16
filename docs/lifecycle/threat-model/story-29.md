# Threat Model: Story 29 (Couriers Section for Staff)

| Threat | Mitigation |
| :--- | :--- |
| Couriers' phones, earnings and ratings are read by outsiders | Staff session required |
| A crafted date causes errors or heavy queries | The period is an enumeration and the date is pattern-checked; a query covers one period |
