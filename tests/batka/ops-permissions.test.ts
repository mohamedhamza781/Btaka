import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { OPS_PERMISSIONS, staffPermissions } from "../../server/modules/iam/accounts.ts";

describe("Operations employees get their permissions automatically", () => {
  it("gives every non-admin employee the Operations set, whatever was stored", () => {
    assert.deepEqual(staffPermissions([]), OPS_PERMISSIONS);
    assert.deepEqual(staffPermissions(["support:manage"]), OPS_PERMISSIONS);
    assert.ok(OPS_PERMISSIONS.includes("dispatch:assign"));
  });

  it("never hands finance approval, staff management or the audit log to Operations", () => {
    for (const forbidden of ["refund:approve", "rbac:manage", "audit:view"]) {
      assert.ok(!OPS_PERMISSIONS.includes(forbidden), forbidden);
    }
  });

  it("leaves an admin (who manages staff) exactly as stored", () => {
    const admin = ["rbac:manage", "refund:approve", "audit:view"];
    assert.deepEqual(staffPermissions(admin), admin);
  });
});
