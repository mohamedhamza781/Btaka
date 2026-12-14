import { isIP } from "node:net";
import type { IncomingHttpHeaders } from "node:http";

/**
 * The visitor's address behind Vercel and Render (AC 15.1). Vercel overwrites
 * X-Forwarded-For with the real client, so its first entry is used. A caller
 * reaching Render directly can forge it, which is why logins are also limited
 * per account.
 */
export function clientAddress(req: { headers: IncomingHttpHeaders; ip?: string }): string {
  const first = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim();
  return isIP(first) ? first : (req.ip ?? "");
}
