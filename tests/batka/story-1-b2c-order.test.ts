import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  confirmAndPayB2COrder,
  lookupGuestOrder,
  quoteB2COrder,
  type B2COrderDeps,
} from "../../server/modules/orders/create-b2c-order.ts";
import type { B2COrder, ContactParty } from "../../server/shared/types.ts";
import type { ChargeResult } from "../../server/modules/payments/ports.ts";

function makeParty(name: string, phone: string, area: string): ContactParty {
  return {
    name,
    phone,
    address: {
      governorate: "GAZA",
      city: "Gaza City",
      area,
      neighborhood: "Al-Rimal",
      details: "Building 12, Floor 2",
    },
  };
}

function makeDeps(overrides?: {
  accepting?: boolean;
  pauseMessageAr?: string;
  pauseMessageEn?: string;
  distanceKm?: number;
  chargeResult?: ChargeResult;
}): { deps: B2COrderDeps; saved: B2COrder[]; chargedAmounts: number[] } {
  const saved: B2COrder[] = [];
  const chargedAmounts: number[] = [];
  let seq = 1;
  const fixedNow = new Date("2026-11-30T10:00:00Z");

  const deps: B2COrderDeps = {
    orders: {
      async save(order) {
        saved.push(order);
      },
      async findByTrackingNumber(trackingNumber) {
        return saved.find((o) => o.trackingNumber === trackingNumber) ?? null;
      },
    },
    operations: {
      async isAcceptingOrders() {
        if (overrides?.accepting === false) {
          return {
            accepting: false,
            pauseMessageAr:
              overrides.pauseMessageAr ?? "تم إيقاف استقبال الطلبات مؤقتاً",
            pauseMessageEn:
              overrides.pauseMessageEn ?? "Order intake is temporarily paused",
          };
        }
        return { accepting: true };
      },
    },
    distanceMatrix: {
      async getDistanceKm() {
        return overrides?.distanceKm ?? 5;
      },
    },
    pricingRules: {
      async getActiveB2CRule() {
        return {
          baseFee: 10,
          perKmRate: 2,
          expressMultiplier: 1.5,
          minFee: 10,
        };
      },
    },
    paymentGateway: {
      async charge(req) {
        chargedAmounts.push(req.amount);
        return (
          overrides?.chargeResult ?? {
            ok: true,
            transactionId: "tx_1001",
            paidAt: fixedNow,
          }
        );
      },
    },
    clock: {
      now: () => fixedNow,
    },
    ids: {
      nextId: (prefix) => `${prefix}_${seq++}`,
      nextTrackingNumber: () => `BTK-2026-${String(seq++).padStart(4, "0")}`,
    },
  };

  return { deps, saved, chargedAmounts };
}

describe("Story 1: B2C Individual Parcel Order, Distance Pricing & Electronic Payment", () => {
  it("ac_1_1: calculates distance-based delivery fee before confirmation", async () => {
    const { deps } = makeDeps({ distanceKm: 5 });

    const standardQuote = await quoteB2COrder(deps, {
      sender: makeParty("Ahmad", "0599111222", "Rimal"),
      recipient: makeParty("Sami", "0599333444", "Tel Al-Hawa"),
      parcelBrief: "Documents envelope",
      serviceType: "STANDARD",
      scheduleType: "IMMEDIATE",
    });

    assert.equal(standardQuote.ok, true);
    if (standardQuote.ok) {
      assert.equal(standardQuote.quote.distanceKm, 5);
      assert.equal(standardQuote.quote.feeAmount, 20); // 10 + 5 * 2
      assert.equal(standardQuote.quote.currency, "ILS");
    }

    const expressQuote = await quoteB2COrder(deps, {
      sender: makeParty("Ahmad", "0599111222", "Rimal"),
      recipient: makeParty("Sami", "0599333444", "Tel Al-Hawa"),
      parcelBrief: "Documents envelope",
      serviceType: "EXPRESS",
      scheduleType: "IMMEDIATE",
    });

    assert.equal(expressQuote.ok, true);
    if (expressQuote.ok) {
      assert.equal(expressQuote.quote.feeAmount, 30); // (10 + 5 * 2) * 1.5
    }
  });

  it("ac_1_2: transitions order to AWAITING_COURIER_ASSIGNMENT when electronic payment succeeds", async () => {
    const { deps, saved, chargedAmounts } = makeDeps({ distanceKm: 5 });

    const res = await confirmAndPayB2COrder(deps, {
      customerId: null,
      sender: makeParty("Ahmad", "0599111222", "Rimal"),
      recipient: makeParty("Sami", "0599333444", "Tel Al-Hawa"),
      parcelBrief: "Book parcel",
      serviceType: "STANDARD",
      scheduleType: "IMMEDIATE",
      paymentMethod: "BANK_CARD",
    });

    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.order.status, "AWAITING_COURIER_ASSIGNMENT");
      assert.equal(res.order.isGuest, true);
      assert.equal(res.receipt.transactionId, "tx_1001");
      assert.equal(chargedAmounts[0], 20);
      assert.equal(saved.length, 1);
      assert.equal(saved[0].timeline.length, 2);
    }
  });

  it("ac_1_3: does not confirm or queue order when electronic payment fails", async () => {
    const { deps, saved } = makeDeps({
      chargeResult: {
        ok: false,
        error: "PaymentDeclined",
        reason: "Insufficient funds",
      },
    });

    const res = await confirmAndPayB2COrder(deps, {
      customerId: "cust_1",
      sender: makeParty("Ahmad", "0599111222", "Rimal"),
      recipient: makeParty("Sami", "0599333444", "Tel Al-Hawa"),
      parcelBrief: "Electronics box",
      serviceType: "STANDARD",
      scheduleType: "IMMEDIATE",
      paymentMethod: "E_WALLET",
    });

    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.error, "PaymentFailed");
      assert.equal(saved.length, 1);
      assert.equal(saved[0].status, "CREATED");
    }
  });

  it("ac_1_4: blocks new order creation with Admin pause message when intake is paused", async () => {
    const { deps } = makeDeps({
      accepting: false,
      pauseMessageAr: "نعتذر، توقف استقبال الطلبات حتى الغد",
      pauseMessageEn: "Orders paused until tomorrow",
    });

    const res = await confirmAndPayB2COrder(deps, {
      customerId: null,
      sender: makeParty("Ahmad", "0599111222", "Rimal"),
      recipient: makeParty("Sami", "0599333444", "Tel Al-Hawa"),
      parcelBrief: "Small box",
      serviceType: "STANDARD",
      scheduleType: "IMMEDIATE",
      paymentMethod: "BANK_CARD",
    });

    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.error, "OrdersPaused");
      assert.equal(res.messageAr, "نعتذر، توقف استقبال الطلبات حتى الغد");
    }
  });

  it("ac_1_guest_tracking_auth: verifies trackingNumber with sender or recipient phone", async () => {
    const { deps } = makeDeps();
    const created = await confirmAndPayB2COrder(deps, {
      customerId: null,
      sender: makeParty("Ahmad", "0599-111-222", "Rimal"),
      recipient: makeParty("Sami", "0599333444", "Tel Al-Hawa"),
      parcelBrief: "Gift",
      serviceType: "STANDARD",
      scheduleType: "IMMEDIATE",
      paymentMethod: "BANK_CARD",
    });

    assert.equal(created.ok, true);
    if (!created.ok) return;

    const okBySender = await lookupGuestOrder(deps, {
      trackingNumber: created.order.trackingNumber,
      phone: "0599111222",
    });
    assert.equal(okBySender.ok, true);

    const okByRecipient = await lookupGuestOrder(deps, {
      trackingNumber: created.order.trackingNumber,
      phone: "0599333444",
    });
    assert.equal(okByRecipient.ok, true);

    const denied = await lookupGuestOrder(deps, {
      trackingNumber: created.order.trackingNumber,
      phone: "0599000000",
    });
    assert.equal(denied.ok, false);
    if (!denied.ok) {
      assert.equal(denied.error, "NotFoundOrUnauthorized");
    }
  });
});
