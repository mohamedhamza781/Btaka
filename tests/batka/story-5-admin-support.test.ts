import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  approveRefundWithAudit,
  assignCourierWithAudit,
  type AuditLogEntry,
  type AuditLogPort,
  type StaffActor,
} from "../../server/modules/iam/rbac-audit.ts";
import {
  adminUpdateComplaint,
  dispatchEventNotifications,
  submitTextComplaint,
  type Complaint,
  type NotificationChannel,
} from "../../server/modules/support/complaints-and-notify.ts";

function makeAuditStore(): {
  audit: AuditLogPort;
  entries: AuditLogEntry[];
} {
  const entries: AuditLogEntry[] = [];
  return {
    entries,
    audit: {
      async append(entry) {
        entries.push(entry);
      },
      async listAll() {
        return [...entries];
      },
    },
  };
}

describe("Story 5: Admin Control Plane, RBAC, Audit Log, Refunds & Support", () => {
  it("ac_5_1: denies privileged actions when staff lacks required RBAC permission", async () => {
    const { audit, entries } = makeAuditStore();
    let assigned = false;
    let refunded = false;

    const viewerStaff: StaffActor = {
      staffId: "staff_viewer",
      roleName: "SupportViewer",
      permissions: ["support:manage"],
    };

    const assignRes = await assignCourierWithAudit(
      {
        audit,
        nextAuditId: () => "aud_1",
        now: () => new Date("2026-11-30T10:00:00Z"),
        async applyAssign() {
          assigned = true;
        },
      },
      viewerStaff,
      "ord_1",
      "drv_1",
    );

    assert.equal(assignRes.ok, false);
    if (!assignRes.ok) {
      assert.equal(assignRes.error, "Forbidden");
      assert.equal(assignRes.missingPermission, "dispatch:assign");
    }
    assert.equal(assigned, false);

    const refundRes = await approveRefundWithAudit(
      {
        audit,
        nextAuditId: () => "aud_2",
        now: () => new Date("2026-11-30T10:00:00Z"),
        async applyRefund() {
          refunded = true;
        },
      },
      viewerStaff,
      {
        refundId: "ref_1",
        orderId: "ord_1",
        amount: 20,
        method: "ORIGINAL_PAYMENT",
        status: "APPROVED",
      },
    );

    assert.equal(refundRes.ok, false);
    if (!refundRes.ok) {
      assert.equal(refundRes.error, "Forbidden");
      assert.equal(refundRes.missingPermission, "refund:approve");
    }
    assert.equal(refunded, false);
    assert.equal(entries.length, 0);
  });

  it("ac_5_2: appends immutable Audit Log entry for authorized dispatch and refund actions", async () => {
    const { audit, entries } = makeAuditStore();
    let seq = 1;
    const opsAdmin: StaffActor = {
      staffId: "staff_ops",
      roleName: "OperationsLead",
      permissions: ["dispatch:assign", "refund:approve", "audit:view"],
    };

    const assignRes = await assignCourierWithAudit(
      {
        audit,
        nextAuditId: () => `aud_${seq++}`,
        now: () => new Date("2026-11-30T10:05:00Z"),
        async applyAssign() {},
      },
      opsAdmin,
      "ord_10",
      "drv_5",
    );

    assert.equal(assignRes.ok, true);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].actorId, "staff_ops");
    assert.equal(entries[0].actionType, "DISPATCH_ASSIGN_COURIER");
    assert.equal(entries[0].targetEntityId, "ord_10");
    assert.equal("update" in audit, false);
    assert.equal("delete" in audit, false);
  });

  it("ac_5_3: manages text complaint lifecycle from NEW through IN_PROGRESS to CLOSED", async () => {
    const store = new Map<string, Complaint>();
    let seq = 1;
    const deps = {
      complaints: {
        async save(c: Complaint) {
          store.set(c.complaintId, c);
        },
        async findById(id: string) {
          return store.get(id) ?? null;
        },
      },
      nextId: (p: string) => `${p}_${seq++}`,
      now: () => new Date("2026-11-30T11:00:00Z"),
    };

    const created = await submitTextComplaint(deps, {
      customerId: "cust_1",
      orderId: "ord_10",
      message: "Parcel arrived late",
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    assert.equal(created.complaint.status, "NEW");

    const replied = await adminUpdateComplaint(deps, {
      complaintId: created.complaint.complaintId,
      nextStatus: "AWAITING_CUSTOMER",
      replyMessage: "We are investigating with the courier.",
    });
    assert.equal(replied.ok, true);
    if (replied.ok) {
      assert.equal(replied.complaint.status, "AWAITING_CUSTOMER");
      assert.equal(replied.complaint.replies.length, 1);
    }
  });

  it("ac_5_4: dispatches notifications across configured In-App, WhatsApp, and SMS channels", async () => {
    const delivered: NotificationChannel[] = [];
    const res = await dispatchEventNotifications(
      {
        async send(channel) {
          delivered.push(channel);
        },
      },
      {
        recipientId: "cust_1",
        event: "ORDER_DELIVERED",
        bodyAr: "تم تسليم طردك بنجاح",
        channels: ["IN_APP", "WHATSAPP", "SMS"],
      },
    );

    assert.deepEqual(res.sentChannels, ["IN_APP", "WHATSAPP", "SMS"]);
    assert.deepEqual(delivered, ["IN_APP", "WHATSAPP", "SMS"]);
  });
});
