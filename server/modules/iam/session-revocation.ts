import type { RequestHandler } from "express";
import { pushSubscriptions } from "../push/push.ts";
import { keyValue } from "../../shared/key-value.ts";
import { MAX_SESSION_TTL_MS, decodeSessionPayload, type SessionRole } from "./session.ts";

/**
 * Server-side revocation for the stateless signed cookies. Two kinds of marker
 * live in the shared key-value store until the cookie would have expired anyway:
 * - a single session id (logout on one device),
 * - a "revoked before" timestamp for a whole account (password change or
 *   deactivation signs out every device).
 */
const COOKIE_PREFIX = "batka_";
const ROLES: readonly SessionRole[] = ["customer", "merchant", "courier", "admin", "ops"];

const sessionKey = (jti: string) => `session-revoked:${jti}`;
const accountKey = (role: SessionRole, sub: string) => `session-revoked-before:${role}:${sub}`;

export async function revokeSession(jti: string | undefined): Promise<void> {
  if (jti) await keyValue.set(sessionKey(jti), "1", MAX_SESSION_TTL_MS);
}

export async function revokeAccountSessions(role: SessionRole, sub: string): Promise<void> {
  await keyValue.set(accountKey(role, sub), String(Date.now()), MAX_SESSION_TTL_MS);
  if (role !== "admin" && role !== "ops") await pushSubscriptions().removeAccount(role, sub);
}

async function isRevoked(token: string, role: SessionRole): Promise<boolean> {
  const session = decodeSessionPayload(token);
  if (!session) return false; // malformed cookies are rejected by readSession itself
  const checks: Promise<string | null>[] = [keyValue.get(accountKey(role, session.sub))];
  if (session.jti) checks.push(keyValue.get(sessionKey(session.jti)));
  const [revokedBefore, revokedOne] = await Promise.all(checks);
  if (revokedOne) return true;
  return revokedBefore !== null && session.iat < Number(revokedBefore);
}

/**
 * Drops revoked session cookies from the request before any route reads them,
 * so every existing `readSession` call keeps working unchanged.
 */
export const dropRevokedSessions: RequestHandler = async (req, _res, next) => {
  try {
    const header = req.headers.cookie;
    if (!header || !header.includes(COOKIE_PREFIX)) {
      next();
      return;
    }
    const kept: string[] = [];
    for (const part of header.split(";").map((p) => p.trim())) {
      const role = ROLES.find((r) => part.startsWith(`${COOKIE_PREFIX}${r}=`));
      const token = role ? part.slice(`${COOKIE_PREFIX}${role}=`.length) : "";
      if (role && (await isRevoked(token, role))) continue;
      kept.push(part);
    }
    req.headers.cookie = kept.join("; ");
    next();
  } catch (error) {
    next(error);
  }
};
