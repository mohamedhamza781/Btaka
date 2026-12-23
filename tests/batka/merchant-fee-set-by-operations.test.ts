import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createB2BOrder } from "../../server/modules/merchants/merchant-orders.ts";
import type { B2BOrder } from "../../server/modules/merchants/types.ts";
import type { ContactParty } from "../../server/shared/types.ts";

function party(name: string, phone: string, area: string): ContactParty {
  return {
    name,
    phone,
    address: { governorate: "GAZA", city: "Gaza City", area, neighborhood: area, details: "Street 10" },
  };
}

function deps(saved: B2BOrder[], charges: unknown[]) {
  return {
    operations: { async isAcceptingOrders() { return { accepting: true as const }; } },
    agreements: {
      async findActiveByMerchantId() {
        return {
          merchantId: "m1",
          merchantName: "Store 1",
          baseFee: 8,
          perKmRate: 1.5,
          expressMultiplier: 1.5,
          feePayer: "MERCHANT" as const,
          isActive: true,
        };
      },
    },
    distanceMatrix: { async getDistanceKm() { return 4; } },
    paymentGateway: {
      async charge(input: unknown) {
        charges.push(input);
        return { ok: true as const, transactionId: "tx_1", paidAt: new Date() };
      },
    },
    orders: {
      async save(o: B2BOrder) { saved.push(o); },
      async findById(id: string) { return saved.find((o) => o.orderId === id) ?? null; },
    },
    adminNotify: { async notifyOrderReadyForPickup() {} },
    clock: { now: () => new Date("2026-12-23T10:00:00Z") },
    ids: { nextId: (p: string) => `${p}_1`, nextTrackingNumber: () => "BTK-100" },
  };
}

const base = {
  merchantId: "m1",
  customer: { name: "Sami", phone: "0599555666" },
  recipient: party("Huda", "0599777888", "Al-Nasser"),
  pickupAddress: party("Store 1", "0599000111", "Al-Rimal").address,
  parcelBrief: "Shoes",
  parcelValue: 120,
  serviceType: "STANDARD" as const,
  readinessStatus: "READY_FOR_PICKUP" as const,
};

describe("store orders are priced by Operations", () => {
  it("a store order without a payment method has no charge, no receipt and no fee yet", async () => {
    const saved: B2BOrder[] = [];
    const charges: unknown[] = [];
    const result = await createB2BOrder(deps(saved, charges) as never, base);
    assert.equal(result.ok, true);
    assert.equal(charges.length, 0);
    assert.equal(saved[0].feeAmount, 0);
    assert.equal(saved[0].receipt, null);
    // The parcel value is recorded for information only.
    assert.equal(saved[0].parcelValue, 120);
  });

  it("an order sent with a payment method is still priced and charged as before", async () => {
    const saved: B2BOrder[] = [];
    const charges: unknown[] = [];
    const result = await createB2BOrder(deps(saved, charges) as never, {
      ...base,
      paymentMethod: "BANK_CARD",
      receiptUrl: "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
    });
    assert.equal(result.ok, true);
    assert.equal(charges.length, 1);
    assert.ok(saved[0].feeAmount > 0);
    assert.equal(saved[0].receipt?.status, "PENDING_REVIEW");
  });
});
