import type { Request, RequestHandler } from "express";
import { clientAddress } from "./client-address.ts";
import { keyValue } from "./key-value.ts";

/** Fixed-window request limiter for unauthenticated endpoints. */
export function rateLimit(
  max: number,
  windowMs: number,
  keyOf: (req: Request<Record<string, string>>) => string = () => "",
): RequestHandler<Record<string, string>> {
  return async (req, res, next) => {
    const route = `${req.method} ${req.baseUrl}${req.route?.path ?? req.path}`;
    const { count, ttlMs } = await keyValue.increment(
      `rate:${route}|${clientAddress(req)}|${keyOf(req)}`,
      windowMs,
    );
    if (count > max) {
      res.setHeader("Retry-After", String(Math.ceil(ttlMs / 1000)));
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
