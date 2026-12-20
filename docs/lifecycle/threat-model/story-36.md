# Threat Model: Story 36 (Remember Login)

| Threat | Mitigation |
| :--- | :--- |
| A stolen phone keeps a staff session for a month | Staff sessions last 7 days at most and the switch is off by default for staff |
| A long-lived cookie cannot be cancelled | The same signed, revocable cookie is used; logout and password change revoke it, and revocation markers last as long as the longest session |
| Credentials are stored in the browser | Only display data is stored; the password and the cookie never reach script code (the cookie is HttpOnly) |
| A remembered flag opens a portal without a session | The flag only skips the form; every API call still needs the cookie, and the app asks the server first |
| A disabled account stays signed in | The session check looks the account up each time and rejects inactive accounts |
| The session check is used to probe accounts | It only answers for the caller's own cookie and reveals nothing without one |
