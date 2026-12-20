# Threat Model: Story 38 (Dashboards Fit Every Screen)

Presentation-only change; it handles no data and adds no routes.

| Threat | Mitigation |
| :--- | :--- |
| Action buttons hidden off-screen lead to wrong clicks on money or dispatch actions | Rows wrap instead of overflowing, and buttons keep one minimum height and width |
| The styling leaks into the customer or courier apps | The theme is applied only inside the dashboard shell |
