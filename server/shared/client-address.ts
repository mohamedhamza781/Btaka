import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { IncomingHttpHeaders } from "node:http";

/** Header that Vercel sets on every API request it forwards (Story 32). */
export const EDGE_SECRET_HEADER = "x-batka-edge";

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** The one shared bucket of requests that did not come through Vercel. */
export const DIRECT_ADDRESS = "direct";

/** True when the request came through our own Vercel project. */
function cameThroughEdge(headers: IncomingHttpHeaders, secret: string): boolean {
  const sent = headers[EDGE_SECRET_HEADER];
  return typeof sent === "string" && timingSafeEqual(digest(sent), digest(secret));
}

/**
 * The visitor's address behind Vercel and Render (AC 15.1, 32.1-32.3). Vercel
 * overwrites X-Forwarded-For with the real client and adds the edge secret, so
 * its first entry is trusted only with the secret. A request without it did not
 * come through Vercel; its address cannot be trusted or even kept stable (the
 * host sees a different proxy address each time), so all of them share one
 * bucket. When no secret is configured the forwarded address is used, as before.
 */
export function clientAddress(req: { headers: IncomingHttpHeaders; ip?: string }): string {
  const secret = process.env.EDGE_SECRET;
  if (secret && !cameThroughEdge(req.headers, secret)) return DIRECT_ADDRESS;
  const first = String(req.headers["x-forwarded-for"] ?? "").split(",")[0].trim();
  return isIP(first) ? first : (req.ip ?? "");
}
