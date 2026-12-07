import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  getActiveCourierTasks,
  submitLeaveOrShiftRequest,
  submitMaintenanceReport,
  syncOfflineMutations,
  type CourierOpsDeps,
} from "../../server/modules/dispatch/courier-ops.ts";
import type {
  CourierAccount,
  CourierOrderRecord,
  LeaveOrShiftRequest,
  MaintenanceReport,
} from "../../server/modules/dispatch/types.ts";
import type { Address } from "../../server/shared/types.ts";

function makeAddr(area: string): Address {
  return {
    governorate: "GAZA",
    city: "Gaza City",
    area,
    neighborhood: "Al-Rimal",
    details: "Building 5",
  };
}

function makeDeps(overrides?: {
  isActive?: boolean;
  orders?: CourierOrderRecord[];
}): {
  deps: CourierOpsDeps;
  orders: CourierOrderRecord[];
  maintenanceReports: MaintenanceReport[];
  leaveRequests: LeaveOrShiftRequest[];
  alerts: string[];
} {
  const fixedNow = new Date("2026-11-30T10:00:00Z");
  let seq = 1;
  const processedKeys = new Set<string>();
  const maintenanceReports: MaintenanceReport[] = [];
  const leaveRequests: LeaveOrShiftRequest[] = [];
  const alerts: string[] = [];

  const courier: CourierAccount = {
    courierId: "drv_1",
    name: "Khaled",
    phone: "0599888999",
    zone: "Gaza",
    vehicleType: "CAR",
    maxWeightKg: 100,
    isActive: overrides?.isActive ?? true,
    isAvailable: true,
  };

  const orders: CourierOrderRecord[] = overrides?.orders ?? [
    {
      orderId: "ord_active",
      trackingNumber: "BTK-0001",
      assignedCourierId: "drv_1",
      status: "COURIER_ASSIGNED",
      pickupAddress: makeAddr("Rimal"),
      deliveryAddress: makeAddr("Tel Al-Hawa"),
      recipientName: "Sami",
      recipientPhone: "0599111222",
      parcelBrief: "Box",
      feeAmount: 25,
      paymentMethod: "BANK_CARD",
      courierRating: 5,
    },
    {
      orderId: "ord_done",
      trackingNumber: "BTK-0000",
      assignedCourierId: "drv_1",
      status: "DELIVERED",
      pickupAddress: makeAddr("Rimal"),
      deliveryAddress: makeAddr("Sabra"),
      recipientName: "Ali",
      recipientPhone: "0599333444",
      parcelBrief: "Envelope",
      feeAmount: 15,
      paymentMethod: "E_WALLET",
      courierRating: 4,
    },
  ];

  const deps: CourierOpsDeps = {
    couriers: {
      async findById(id) {
        return id === courier.courierId ? courier : null;
      },
    },
    tasks: {
      async findByCourierId(id) {
        return orders.filter((o) => o.assignedCourierId === id);
      },
      async findOrderById(orderId) {
        return orders.find((o) => o.orderId === orderId) ?? null;
      },
      async saveOrder(order) {
        const idx = orders.findIndex((o) => o.orderId === order.orderId);
        if (idx >= 0) orders[idx] = order;
      },
    },
    idempotency: {
      async hasProcessed(key) {
        return processedKeys.has(key);
      },
      async markProcessed(key) {
        processedKeys.add(key);
      },
    },
    requests: {
      async saveMaintenanceReport(r) {
        maintenanceReports.push(r);
      },
      async saveLeaveOrShiftRequest(r) {
        leaveRequests.push(r);
      },
    },
    adminAlert: {
      async notifyMaintenanceReport(r) {
        alerts.push(`maint:${r.reportId}`);
      },
      async notifyLeaveOrShiftRequest(r) {
        alerts.push(`leave:${r.requestId}`);
      },
    },
    clock: { now: () => fixedNow },
    ids: {
      nextId: (p) => `${p}_${seq++}`,
      nextTrackingNumber: () => `BTK-${seq++}`,
    },
  };

  return { deps, orders, maintenanceReports, leaveRequests, alerts };
}

describe("Story 4: Courier PWA & Offline-First Task Execution", () => {
  it("ac_4_1: exposes only active assigned tasks without fees, payment details, history, or ratings", async () => {
    const { deps } = makeDeps();
    const res = await getActiveCourierTasks(deps, "drv_1");

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.tasks.length, 1);
      assert.equal(res.tasks[0].orderId, "ord_active");
      assert.equal("feeAmount" in res.tasks[0], false);
      assert.equal("paymentMethod" in res.tasks[0], false);
      assert.equal("courierRating" in res.tasks[0], false);
    }
  });

  it("ac_4_2: syncs offline status transitions idempotently without duplicate mutations", async () => {
    const { deps, orders } = makeDeps();
    const t1 = new Date("2026-11-30T10:10:00Z");
    const t2 = new Date("2026-11-30T10:20:00Z");

    const firstSync = await syncOfflineMutations(deps, "drv_1", [
      {
        idempotencyKey: "idem_1",
        orderId: "ord_active",
        targetStatus: "PARCEL_PICKED_UP",
        clientTimestamp: t1,
      },
      {
        idempotencyKey: "idem_2",
        orderId: "ord_active",
        targetStatus: "OUT_FOR_DELIVERY",
        clientTimestamp: t2,
      },
    ]);

    assert.equal(firstSync.ok, true);
    if (firstSync.ok) {
      assert.equal(firstSync.outcomes[0].status, "APPLIED");
      assert.equal(firstSync.outcomes[1].status, "APPLIED");
      assert.equal(orders[0].status, "OUT_FOR_DELIVERY");
    }

    // Replaying the same idempotencyKey returns IDEMPOTENT_REPLAY safely
    const replaySync = await syncOfflineMutations(deps, "drv_1", [
      {
        idempotencyKey: "idem_1",
        orderId: "ord_active",
        targetStatus: "PARCEL_PICKED_UP",
        clientTimestamp: t1,
      },
    ]);
    assert.equal(replaySync.ok, true);
    if (replaySync.ok) {
      assert.equal(replaySync.outcomes[0].status, "IDEMPOTENT_REPLAY");
      assert.equal(orders[0].status, "OUT_FOR_DELIVERY");
    }
  });

  it("ac_4_3: records maintenance report (NEW) and leave request (PENDING) and alerts Admin", async () => {
    const { deps, maintenanceReports, leaveRequests, alerts } = makeDeps();

    const maint = await submitMaintenanceReport(
      deps,
      "drv_1",
      "Brake pads need replacement",
    );
    assert.equal(maint.ok, true);
    if (maint.ok) {
      assert.equal(maint.record.status, "NEW");
      assert.equal(maintenanceReports.length, 1);
    }

    const leave = await submitLeaveOrShiftRequest(
      deps,
      "drv_1",
      "LEAVE",
      "Requesting leave on Friday",
    );
    assert.equal(leave.ok, true);
    if (leave.ok) {
      assert.equal(leave.record.status, "PENDING");
      assert.equal(leaveRequests.length, 1);
      assert.equal(alerts.length, 2);
    }
  });

  it("ac_4_active_courier_guard: rejects deactivated courier from viewing or syncing tasks", async () => {
    const { deps } = makeDeps({ isActive: false });
    const res = await syncOfflineMutations(deps, "drv_1", [
      {
        idempotencyKey: "idem_x",
        orderId: "ord_active",
        targetStatus: "PARCEL_PICKED_UP",
        clientTimestamp: new Date("2026-11-30T10:10:00Z"),
      },
    ]);

    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.error, "CourierInactiveOrMissing");
    }
  });

  it("ac_4_sync_conflict: flags CONFLICT when Admin cancelled order while courier was offline", async () => {
    const { deps, orders } = makeDeps();
    orders[0].status = "CANCELLED";

    const res = await syncOfflineMutations(deps, "drv_1", [
      {
        idempotencyKey: "idem_stale",
        orderId: "ord_active",
        targetStatus: "PARCEL_PICKED_UP",
        clientTimestamp: new Date("2026-11-30T10:15:00Z"),
      },
    ]);

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.outcomes[0].status, "CONFLICT");
    }
  });
});
