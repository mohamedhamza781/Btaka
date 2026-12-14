import type { Request, RequestHandler } from "express";

/** Fixed-window, in-process request limiter for unauthenticated endpoints. */
export function rateLimit(
  max: number,
  windowMs: number,
  keyOf: (req: Request<Record<string, string>>) => string = () => "",
): RequestHandler<Record<string, string>> {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req, res, next) => {
    const now = Date.now();
    if (hits.size > 10_000) {
      for (const [key, entry] of hits) if (entry.resetAt < now) hits.delete(key);
    }
    const key = `${req.ip}|${keyOf(req)}`;
    let entry = hits.get(key);
    if (!entry || entry.resetAt < now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      res.setHeader("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
      res.status(429).json({
        ok: false,
        error: "TooManyRequests",
        messageAr: "طلبات كثيرة، يرجى المحاولة بعد قليل",
      });
      return;
    }
    next();
  };
}
