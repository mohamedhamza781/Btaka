export type Permission =
  | "dispatch:assign"
  | "refund:approve"
  | "pricing:edit"
  | "rbac:manage"
  | "support:manage"
  | "audit:view";

export interface StaffActor {
  staffId: string;
  roleName: string;
  permissions: readonly Permission[];
}

export interface AuditLogEntry {
  entryId: string;
  actorId: string;
  actionType: string;
  targetEntityId: string;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown>;
  occurredAt: Date;
}

/**
 * Append-only Audit Log Port (AC 5.2):
 * Exposes append and query only — update/delete operations are intentionally absent.
 */
export interface AuditLogPort {
  append(entry: AuditLogEntry): Promise<void>;
  listAll(): Promise<readonly AuditLogEntry[]>;
}

export interface RefundDecisionRecord {
  refundId: string;
  orderId: string;
  amount: number;
  method: "ORIGINAL_PAYMENT" | "CUSTOMER_WALLET" | "MANUAL_SETTLEMENT";
  status: "APPROVED" | "REJECTED";
}

export type PrivilegedActionResult<T> =
  | { ok: true; data: T; auditEntry: AuditLogEntry }
  | {
      ok: false;
      error: "Forbidden";
      missingPermission: Permission;
      messageAr: string;
      messageEn: string;
    };

async function executePrivilegedAction<T>(
  deps: {
    audit: AuditLogPort;
    nextAuditId: () => string;
    now: () => Date;
  },
  actor: StaffActor,
  requiredPermission: Permission,
  actionType: string,
  targetEntityId: string,
  beforeState: Record<string, unknown> | null,
  afterState: Record<string, unknown>,
  run: () => Promise<T>,
): Promise<PrivilegedActionResult<T>> {
  if (!actor.permissions.includes(requiredPermission)) {
    return {
      ok: false,
      error: "Forbidden",
      missingPermission: requiredPermission,
      messageAr: "ليس لديك الصلاحية اللازمة لتنفيذ هذا الإجراء",
      messageEn: `Missing required permission: ${requiredPermission}`,
    };
  }

  const data = await run();
  const auditEntry: AuditLogEntry = {
    entryId: deps.nextAuditId(),
    actorId: actor.staffId,
    actionType,
    targetEntityId,
    beforeState,
    afterState,
    occurredAt: deps.now(),
  };

  await deps.audit.append(auditEntry);
  return { ok: true, data, auditEntry };
}

/**
 * Assigns a courier to an order with RBAC enforcement and immutable audit logging.
 */
export async function assignCourierWithAudit(
  deps: {
    audit: AuditLogPort;
    nextAuditId: () => string;
    now: () => Date;
    applyAssign: (orderId: string, courierId: string) => Promise<void>;
  },
  actor: StaffActor,
  orderId: string,
  courierId: string,
): Promise<PrivilegedActionResult<{ orderId: string; courierId: string }>> {
  return executePrivilegedAction(
    deps,
    actor,
    "dispatch:assign",
    "DISPATCH_ASSIGN_COURIER",
    orderId,
    { assignedCourierId: null },
    { assignedCourierId: courierId },
    async () => {
      await deps.applyAssign(orderId, courierId);
      return { orderId, courierId };
    },
  );
}

/**
 * Approves or rejects a refund request with RBAC enforcement and immutable audit logging.
 */
export async function approveRefundWithAudit(
  deps: {
    audit: AuditLogPort;
    nextAuditId: () => string;
    now: () => Date;
    applyRefund: (record: RefundDecisionRecord) => Promise<void>;
  },
  actor: StaffActor,
  record: RefundDecisionRecord,
): Promise<PrivilegedActionResult<RefundDecisionRecord>> {
  return executePrivilegedAction(
    deps,
    actor,
    "refund:approve",
    "REFUND_DECISION",
    record.refundId,
    { status: "PENDING_REVIEW" },
    { status: record.status, amount: record.amount, method: record.method },
    async () => {
      await deps.applyRefund(record);
      return record;
    },
  );
}
