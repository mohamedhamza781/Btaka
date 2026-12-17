# Threat Model: Story 32 (Trusted Client Address)

| Threat | Mitigation |
| :--- | :--- |
| A caller reaches the API directly and forges `X-Forwarded-For` to dodge per-address limits (OTP sends, orders, complaints, tracking) | The forwarded address is trusted only when the request carries the edge secret that only Vercel adds |
| A visitor sends the secret header through Vercel | Vercel replaces the header on every API request, so a visitor's value never reaches the API |
| The secret is guessed or compared by timing | It is long and random, and compared with a constant-time function on hashes |
| The secret leaks in logs or the repository | It lives only in the Vercel and Render environments; the code never logs it |
| Direct callers get a fresh address each time (the host shows a different proxy address) | They all share one bucket, so they cannot multiply their limit; this only affects direct callers, not visitors |
