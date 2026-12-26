import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Request, RequestHandler, Response } from "express";

/**
 * Stateless signed session cookies (AC 7.2). One cookie per role so that
 * different portals can stay signed in side by side.
 */
export type SessionRole = "customer" | "merchant" | "courier" | "admin" | "ops";

export interface Session {
  sub: string;
  role: SessionRole;
  exp: number;
  /** Issue time in milliseconds; older cookies without it fall back to exp minus the lifetime. */
  iat: number;
  /** Random id so a single device can be signed out server-side. */
  jti?: string;
}

const TTL_SECONDS = 60 * 60 * 12;
export const SESSION_TTL_MS = TTL_SECONDS * 1000;

const DAY_SECONDS = 60 * 60 * 24;
/** "Stay signed in" lifetimes (Story 36): staff keep a shorter one than merchants and couriers. */
const REMEMBER_TTL_SECONDS: Partial<Record<SessionRole, number>> = {
  merchant: 30 * DAY_SECONDS,
  courier: 30 * DAY_SECONDS,
  admin: 7 * DAY_SECONDS,
  ops: 7 * DAY_SECONDS,
};
/**
 * A customer or a courier stays signed in until they sign out themselves. Browsers cap a cookie at about 400 days, and the
 * session is renewed whenever the app is opened, so in practice it never ends while the app is used.
 */
const CUSTOMER_TTL_SECONDS = 400 * DAY_SECONDS;
/** How old a customer session may get before opening the app issues a fresh one. */
export const CUSTOMER_RENEW_AFTER_MS = 7 * DAY_SECONDS * 1000;
/** Revocation markers must outlive the longest session that can exist. */
export const MAX_SESSION_TTL_MS = CUSTOMER_TTL_SECONDS * 1000;
let ephemeralSecret = "";

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

function secret(): string {
  const configured = process.env.SESSION_SECRET;
  if (configured && configured.length >= 32) return configured;
  if (isProduction()) {
    throw new Error("SESSION_SECRET (32+ characters) is required in production");
  }
  ephemeralSecret ||= randomBytes(32).toString("hex");
  return ephemeralSecret;
}

/** Fails fast at startup instead of at the first login. */
export function assertSessionConfig(): void {
  secret();
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

function cookieName(role: SessionRole): string {
  return `batka_${role}`;
}

function cookieOptions() {
  return { httpOnly: true, sameSite: "lax" as const, secure: isProduction(), path: "/api" };
}

export function startSession(
  res: Response,
  role: SessionRole,
  sub: string,
  options: { remember?: boolean } = {},
): void {
  const ttlSeconds =
    role === "customer" || role === "courier"
      ? CUSTOMER_TTL_SECONDS
      : (options.remember && REMEMBER_TTL_SECONDS[role]) || TTL_SECONDS;
  const now = Date.now();
  const session: Session = {
    sub,
    role,
    exp: Math.floor(now / 1000) + ttlSeconds,
    iat: now,
    jti: randomBytes(12).toString("base64url"),
  };
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
  res.cookie(cookieName(role), `${payload}.${sign(payload)}`, {
    ...cookieOptions(),
    maxAge: ttlSeconds * 1000,
  });
}

export function endSession(res: Response, role: SessionRole): void {
  res.clearCookie(cookieName(role), cookieOptions());
}

/** Reads the payload of a cookie value WITHOUT checking its signature (revocation lookups only). */
export function decodeSessionPayload(token: string): Session | null {
  try {
    const [payload] = token.split(".");
    if (!payload) return null;
    const raw = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<Session>;
    if (typeof raw.sub !== "string" || typeof raw.exp !== "number") return null;
    return { ...raw, iat: raw.iat ?? raw.exp * 1000 - SESSION_TTL_MS } as Session;
  } catch {
    return null;
  }
}

export function readSession(req: Request, role: SessionRole): Session | null {
  const prefix = `${cookieName(role)}=`;
  const token = (req.headers.cookie ?? "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
  if (!token) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Session;
  if (session.role !== role || session.exp < Date.now() / 1000) return null;
  return session;
}

export function unauthorized(res: Response): void {
  res.status(401).json({
    ok: false,
    error: "Unauthenticated",
    messageAr: "يرجى تسجيل الدخول للمتابعة",
  });
}

export function forbidden(res: Response): void {
  res.status(403).json({
    ok: false,
    error: "Forbidden",
    messageAr: "ليس لديك الصلاحية اللازمة لتنفيذ هذا الإجراء",
  });
}

/** Sets `res.locals.userId` from the session of the given role. */
export function requireRole(
  role: SessionRole,
  isActive: (id: string) => Promise<boolean>,
): RequestHandler {
  return async (req, res, next) => {
    const session = readSession(req, role);
    if (!session || !(await isActive(session.sub))) {
      unauthorized(res);
      return;
    }
    res.locals.userId = session.sub;
    next();
  };
}
