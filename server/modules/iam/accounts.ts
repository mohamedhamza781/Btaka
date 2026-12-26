import type { Request } from "express";
import { prisma } from "../../adapters/prisma/client.ts";
import { hashPassword, verifyPassword } from "./passwords.ts";
import { isProduction, readSession, type SessionRole } from "./session.ts";

/** Account lookup for staff, merchants and couriers. */
export type PortalRole = Exclude<SessionRole, "customer">;

export interface Account {
  id: string;
  /** What the portal shows for this account: the person's name when known. */
  displayName: string;
  /** The sign-in email for staff accounts. */
  login?: string;
  fullName?: string;
  passwordHash: string;
  roleName?: string;
  permissions: string[];
}

export const STAFF_PERMISSIONS = [
  "dispatch:assign",
  "refund:approve",
  "pricing:edit",
  "rbac:manage",
  "support:manage",
  "audit:view",
];

/**
 * Everything an Operations employee needs, granted automatically: dispatch, order monitoring, complaints and the
 * settings the Operations portal edits. Finance approvals, staff management and the audit log stay with the admin.
 */
export const OPS_PERMISSIONS = ["dispatch:assign", "orders:monitor", "support:manage", "pricing:edit"];

/** An account that can manage staff is an admin and keeps its permissions; every other employee gets the Operations set. */
export function staffPermissions(stored: readonly string[]): string[] {
  return stored.includes("rbac:manage") ? [...stored] : [...OPS_PERMISSIONS];
}

type AccountKind = "staff" | "merchant" | "courier";

// Demo accounts exist only for local development without a database.
const demoHash = hashPassword("123456");
const demoAccounts: Array<Account & { kind: AccountKind; login: string }> = [
  {
    kind: "staff",
    login: "ops@example.test",
    id: "staff_ops",
    displayName: "ops@example.test",
    roleName: "OperationsLead",
    permissions: STAFF_PERMISSIONS,
    passwordHash: demoHash,
  },
  {
    kind: "merchant",
    login: "store@example.test",
    id: "merch_1",
    displayName: "متجر تجريبي",
    permissions: [],
    passwordHash: demoHash,
  },
  {
    kind: "courier",
    login: "0500000003",
    id: "drv_1",
    displayName: "سائق تجريبي",
    permissions: [],
    passwordHash: demoHash,
  },
  {
    kind: "courier",
    login: "0599777666",
    id: "drv_2",
    displayName: "خالد يوسف",
    permissions: [],
    passwordHash: demoHash,
  },
];

async function findAccount(
  role: PortalRole,
  by: { id: string } | { login: string },
): Promise<Account | null> {
  const kind: AccountKind = role === "admin" || role === "ops" ? "staff" : role;
  if (!process.env.DATABASE_URL) {
    if (isProduction()) return null;
    return (
      demoAccounts.find(
        (a) => a.kind === kind && ("id" in by ? a.id === by.id : a.login === by.login),
      ) ?? null
    );
  }
  if (kind === "merchant") {
    const where = "id" in by ? { id: by.id } : { email: by.login.toLowerCase() };
    const m = await prisma.merchant.findFirst({ where: { ...where, isActive: true, approvalStatus: "APPROVED" } });
    return m && { id: m.id, displayName: m.name, passwordHash: m.passwordHash, permissions: [] };
  }
  if (kind === "courier") {
    const where = "id" in by ? { id: by.id } : { phone: by.login };
    const c = await prisma.courier.findFirst({ where: { ...where, isActive: true } });
    return c && { id: c.id, displayName: c.name, passwordHash: c.passwordHash, permissions: [] };
  }
  const where = "id" in by ? { id: by.id } : { email: by.login.toLowerCase() };
  const s = await prisma.staffUser.findFirst({ where: { ...where, isActive: true } });
  return (
    s && {
      id: s.id,
      displayName: (s.fullName ?? "").trim() || s.email,
      login: s.email,
      fullName: s.fullName ?? "",
      passwordHash: s.passwordHash,
      roleName: s.roleName,
      permissions: staffPermissions(s.permissions),
    }
  );
}

/** For a correct merchant password only: why a store cannot sign in yet, if approval is the reason. */
export async function merchantApprovalBlock(
  login: string,
  password: string,
): Promise<"PENDING" | "REJECTED" | null> {
  if (!process.env.DATABASE_URL) return null;
  const m = await prisma.merchant.findUnique({ where: { email: login.toLowerCase() } });
  if (!m || m.approvalStatus === "APPROVED" || !verifyPassword(password, m.passwordHash)) return null;
  return m.approvalStatus;
}

export async function authenticate(
  role: PortalRole,
  login: string,
  password: string,
): Promise<Account | null> {
  const account = await findAccount(role, { login });
  // Hash even for unknown accounts so response time does not reveal which exist.
  const valid = verifyPassword(password, account?.passwordHash ?? demoHash);
  return account && valid ? account : null;
}

/** The signed-in account, or null when it was removed or disabled. */
export async function findActiveAccount(role: PortalRole, id: string): Promise<Account | null> {
  return findAccount(role, { id });
}

export async function isActiveAccount(role: PortalRole, id: string): Promise<boolean> {
  return Boolean(await findAccount(role, { id }));
}

/** Resolves the staff member behind either the admin or the ops cookie. */
export async function currentStaff(req: Request): Promise<Account | null> {
  const session = readSession(req, "admin") ?? readSession(req, "ops");
  return session ? findAccount(session.role as PortalRole, { id: session.sub }) : null;
}
