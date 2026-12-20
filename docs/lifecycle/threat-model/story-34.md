# Threat Model: Story 34 (Branded Launch Without a Dark Flash)

| Threat | Mitigation |
| :--- | :--- |
| A stale logo is shown forever | Logo and icons are served from the phone and refreshed in the background, so a change appears from the next open |
| A stale app file is served after a release | Only hashed files are cached first; their names change with every build, and pages are always fetched fresh |
| Private data is stored in the phone cache | Only same-origin static files are cached; API calls, pages and uploaded images are never stored |
| The cache grows without limit | Cached files are capped and the oldest are dropped |
| A cached file is poisoned | Only successful same-origin responses to GET requests are stored |
