# Threat Model: Story 28 (Customer Rates a Delivery)

| Threat | Mitigation |
| :--- | :--- |
| Someone else rates an order | The signed-in customer must own it |
| Ratings before delivery or out of range | Refused by the server |
| A courier identifies and pressures a customer | Couriers never receive ratings |
