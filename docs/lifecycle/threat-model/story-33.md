# Threat Model: Story 33 (Optional Delivery Photo)

| Threat | Mitigation |
| :--- | :--- |
| A courier attaches a photo to another courier's order | The order must be assigned to the courier in the session |
| A photo is replaced after the fact to hide a dispute | It can be stored once, and only for a delivered order |
| A file that is not an image or is oversized | Only PNG, JPEG or WebP data URLs pass validation, and the device compresses first |
| A customer or merchant reads the photo | Only staff routes return it, behind the staff session |
| The photo shows a person or a home | It is kept private in storage, shown by short-lived signed links, and never listed with orders |
| A failed upload loses the delivery | The delivery is confirmed first; the photo is a separate request |
