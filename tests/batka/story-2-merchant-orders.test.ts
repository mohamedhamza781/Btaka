import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createB2BOrder,
  getMerchantOrderView,
  markOrderReadyForPickup,
  merchantUpdateExpectedReadyAt,
  type MerchantOrderDeps,
} from "../../server/modules/merchants/merchant-orders.ts";
import type { B2BOrder, MerchantAgreement } from "../../server/modules/merchants/types.ts";
import type { Address } from "../../server/shared/types.ts";

function makeAddr(area: string): Address {
  return {
    governorate: "GAZA",
    city: "Gaza City",
    area,
    neighborhood: "Al-Rimal",
    details: "Shop 4",
  };
}

function makeDeps(agreement?: Partial<MerchantAgreement>): {
  deps: MerchantOrderDeps;
  saved: B2BOrder[];
  notified: string[];
} {
  const saved: B2BOrder[] = [];
  const notified: string[] = [];
  const fixedNow = new Date("2026-11-30T10:00:00Z");
  let seq = 1;

  const activeAgreement: MerchantAgreement = {
    merchantId: "merch_1",
    merchantName: "Al-Noor Store",
    baseFee: 8,
    perKmRate: 1.5,
    expressMultiplier: 1.5,
    feePayer: "MERCHANT",
    isActive: true,
    ...agreement,
  };

  const deps: MerchantOrderDeps = {
    agreements: {
      async findActiveByMerchantId(merchantId) {
        return merchantId === activeAgreement.merchantId && activeAgreement.isActive
          ? activeAgreement
          : null;
      },
    },
    orders: {
      async save(order) {
        const idx = saved.findIndex((o) => o.orderId === order.orderId);
        if (idx >= 0) saved[idx] = order;
        else saved.push(order);
      },
      async findById(orderId) {
        return saved.find((o) => o.orderId === orderId) ?? null;
      },
    },
    operations: {
      async isAcceptingOrders() {
        return { accepting: true };
      },
    },
    distanceMatrix: {
      async getDistanceKm() {
        return 4;
      },
    },
    paymentGateway: {
      async charge() {
        return { ok: true, transactionId: "tx_b2b_1", paidAt: fixedNow };
      },
    },
    adminNotify: {
      async notifyOrderReadyForPickup(payload) {
        notified.push(payload.orderId);
      },
    },
    clock: { now: () => fixedNow },
    ids: {
      nextId: (p) => `${p}_${seq++}`,
      nextTrackingNumber: () => `BTK-B2B-${String(seq++).padStart(4, "0")}`,
    },
  };

  return { deps, saved, notified };
}

describe("Story 2: B2B Merchant Order Creation & Readiness Workflow", () => {
  it("ac_2_1: calculates delivery fee per merchant agreement and fee-payer responsibility", async () => {
    const { deps } = makeDeps({ feePayer: "CUSTOMER" });

    const res = await createB2BOrder(deps, {
      merchantId: "merch_1",
      customer: { name: "Tariq", phone: "0599111222" },
      recipient: {
        name: "Tariq",
        phone: "0599111222",
        address: makeAddr("Tel Al-Hawa"),
      },
      pickupAddress: makeAddr("Rimal"),
      parcelBrief: "Clothing parcel",
      serviceType: "STANDARD",
      readinessStatus: "READY_FOR_PICKUP",
      paymentMethod: "BANK_CARD",
    });

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.order.feeAmount, 14); // 8 + 4 * 1.5
      assert.equal(res.order.feePayer, "CUSTOMER");
      assert.equal(res.order.status, "AWAITING_COURIER_ASSIGNMENT");
    }
  });

  it("ac_2_2: records NEEDS_PREPARATION with expectedReadyAt and blocks merchant self-editing", async () => {
    const { deps } = makeDeps();
    const expectedReadyAt = new Date("2026-11-30T12:00:00Z");

    const res = await createB2BOrder(deps, {
      merchantId: "merch_1",
      customer: { name: "Nour", phone: "0599222333" },
      recipient: {
        name: "Nour",
        phone: "0599222333",
        address: makeAddr("Sheikh Radwan"),
      },
      pickupAddress: makeAddr("Rimal"),
      parcelBrief: "Custom gift box",
      serviceType: "STANDARD",
      readinessStatus: "NEEDS_PREPARATION",
      expectedReadyAt,
      paymentMethod: "E_WALLET",
    });

    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.order.readinessStatus, "NEEDS_PREPARATION");

    const editRes = await merchantUpdateExpectedReadyAt();
    assert.equal(editRes.ok, false);
    if (!editRes.ok) {
      assert.equal(editRes.error, "CannotSelfEditExpectedReadyAt");
    }
  });

  it("ac_2_3: marks order READY_FOR_PICKUP and notifies Admin for courier dispatch", async () => {
    const { deps, notified } = makeDeps();
    const res = await createB2BOrder(deps, {
      merchantId: "merch_1",
      customer: { name: "Laila", phone: "0599444555" },
      recipient: {
        name: "Laila",
        phone: "0599444555",
        address: makeAddr("Al-Nasser"),
      },
      pickupAddress: makeAddr("Rimal"),
      parcelBrief: "Perfume package",
      serviceType: "EXPRESS",
      readinessStatus: "NEEDS_PREPARATION",
      expectedReadyAt: new Date("2026-11-30T11:30:00Z"),
      paymentMethod: "BANK_CARD",
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;

    const readyRes = await markOrderReadyForPickup(
      deps,
      "merch_1",
      res.order.orderId,
    );
    assert.equal(readyRes.ok, true);
    if (readyRes.ok) {
      assert.equal(readyRes.order.readinessStatus, "READY_FOR_PICKUP");
      assert.equal(notified.includes(res.order.orderId), true);
    }
  });

  it("ac_2_4: shows only current status and assigned courier name + phone (no timeline)", async () => {
    const { deps, saved } = makeDeps();
    const res = await createB2BOrder(deps, {
      merchantId: "merch_1",
      customer: { name: "Omar", phone: "0599666777" },
      recipient: {
        name: "Omar",
        phone: "0599666777",
        address: makeAddr("Sabra"),
      },
      pickupAddress: makeAddr("Rimal"),
      parcelBrief: "Shoes",
      serviceType: "STANDARD",
      readinessStatus: "READY_FOR_PICKUP",
      paymentMethod: "BANK_CARD",
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;

    saved[0].status = "COURIER_ASSIGNED";
    saved[0].assignedCourier = { name: "Khaled", phone: "0599888999" };

    const viewRes = await getMerchantOrderView(
      deps,
      "merch_1",
      res.order.orderId,
    );
    assert.equal(viewRes.ok, true);
    if (viewRes.ok) {
      assert.equal(viewRes.view.status, "COURIER_ASSIGNED");
      assert.deepEqual(viewRes.view.assignedCourier, {
        name: "Khaled",
        phone: "0599888999",
      });
      assert.equal("timeline" in viewRes.view, false);
    }
  });

  it("ac_2_tenant_isolation: prevents Merchant B from accessing Merchant A orders", async () => {
    const { deps } = makeDeps();
    const res = await createB2BOrder(deps, {
      merchantId: "merch_1",
      customer: { name: "Omar", phone: "0599666777" },
      recipient: {
        name: "Omar",
        phone: "0599666777",
        address: makeAddr("Sabra"),
      },
      pickupAddress: makeAddr("Rimal"),
      parcelBrief: "Shoes",
      serviceType: "STANDARD",
      readinessStatus: "READY_FOR_PICKUP",
      paymentMethod: "BANK_CARD",
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;

    const viewRes = await getMerchantOrderView(
      deps,
      "merch_2",
      res.order.orderId,
    );
    assert.equal(viewRes.ok, false);
    if (!viewRes.ok) {
      assert.equal(viewRes.error, "NotFoundOrForbidden");
    }
  });
});
