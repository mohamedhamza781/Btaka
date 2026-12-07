import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateIntakeState,
  isValidTimeHHmm,
  isWithinBlackoutWindow,
  sanitizeReceiptUrl,
} from "../../server/modules/operations/intake-window.ts";
import {
  confirmAndPayB2COrder,
  type B2COrderDeps,
} from "../../server/modules/orders/create-b2c-order.ts";
import { createB2BOrder } from "../../server/modules/merchants/merchant-orders.ts";
import type { B2COrder, ContactParty } from "../../server/shared/types.ts";
import type { B2BOrder } from "../../server/modules/merchants/types.ts";

function makeParty(name: string, phone: string, area: string): ContactParty {
  return {
    name,
    phone,
    address: {
      governorate: "GAZA",
      city: "Gaza City",
      area,
      neighborhood: area,
      details: "Street 10",
    },
  };
}

describe("Story 6: Transfer Receipt & Scheduled Blackout Window", () => {
  it("ac_6_blackout_validation: validates HH:mm time strings", () => {
    assert.equal(isValidTimeHHmm("08:00"), true);
    assert.equal(isValidTimeHHmm("23:59"), true);
    assert.equal(isValidTimeHHmm("24:00"), false);
    assert.equal(isValidTimeHHmm("12:60"), false);
    assert.equal(isValidTimeHHmm("invalid"), false);
  });

  it("ac_6_blackout_enforcement: evaluates same-day and overnight blackout windows in Asia/Gaza", () => {
    // Same-day window: 13:00 - 15:00 Asia/Gaza (UTC+2 in winter -> 11:30Z is 13:30 Gaza)
    const insideSameDay = new Date("2026-12-07T11:30:00Z");
    const outsideSameDay = new Date("2026-12-07T13:30:00Z"); // 15:30 Gaza
    assert.equal(
      isWithinBlackoutWindow(insideSameDay, "13:00", "15:00", "Asia/Gaza"),
      true,
    );
    assert.equal(
      isWithinBlackoutWindow(outsideSameDay, "13:00", "15:00", "Asia/Gaza"),
      false,
    );

    // Overnight window: 22:00 - 08:00 Asia/Gaza (21:00Z -> 23:00 Gaza, 05:00Z -> 07:00 Gaza, 07:00Z -> 09:00 Gaza)
    assert.equal(
      isWithinBlackoutWindow(new Date("2026-12-07T21:00:00Z"), "22:00", "08:00", "Asia/Gaza"),
      true,
    );
    assert.equal(
      isWithinBlackoutWindow(new Date("2026-12-07T05:00:00Z"), "22:00", "08:00", "Asia/Gaza"),
      true,
    );
    assert.equal(
      isWithinBlackoutWindow(new Date("2026-12-07T07:00:00Z"), "22:00", "08:00", "Asia/Gaza"),
      false,
    );

    const paused = evaluateIntakeState(
      {
        acceptingOrders: true,
        pauseMessageAr: "لا نستقبل طلبات حالياً",
        blackoutEnabled: true,
        blackoutStart: "22:00",
        blackoutEnd: "08:00",
      },
      new Date("2026-12-07T21:00:00Z"),
    );
    assert.equal(paused.accepting, false);

    const open = evaluateIntakeState(
      {
        acceptingOrders: true,
        pauseMessageAr: "لا نستقبل طلبات حالياً",
        blackoutEnabled: true,
        blackoutStart: "22:00",
        blackoutEnd: "08:00",
      },
      new Date("2026-12-07T07:00:00Z"),
    );
    assert.equal(open.accepting, true);
  });

  it("ac_6_receipt_sanitization: allows safe image data URLs and HTTPS URLs only", () => {
    assert.equal(
      sanitizeReceiptUrl("data:image/png;base64,iVBORw0KGgo="),
      "data:image/png;base64,iVBORw0KGgo=",
    );
    assert.equal(
      sanitizeReceiptUrl("https://cdn.example.com/receipt.jpg"),
      "https://cdn.example.com/receipt.jpg",
    );
    assert.equal(sanitizeReceiptUrl("data:image/svg+xml;base64,PHN2Zz4="), null);
    assert.equal(sanitizeReceiptUrl("javascript:alert(1)"), null);
    assert.equal(sanitizeReceiptUrl(""), null);
  });

  it("ac_6_receipt_propagation: preserves receiptUrl on B2C and B2B order creation", async () => {
    const savedB2C: B2COrder[] = [];
    const savedB2B: B2BOrder[] = [];
    const receiptDataUrl = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

    const b2cDeps: B2COrderDeps = {
      orders: {
        async save(o) {
          savedB2C.push(o);
        },
        async findByTrackingNumber(tn) {
          return savedB2C.find((o) => o.trackingNumber === tn) ?? null;
        },
      },
      operations: {
        async isAcceptingOrders() {
          return { accepting: true };
        },
      },
      distanceMatrix: {
        async getDistanceKm() {
          return 5;
        },
      },
      pricingRules: {
        async getActiveB2CRule() {
          return { baseFee: 10, perKmRate: 2, expressMultiplier: 1.5, minFee: 10 };
        },
      },
      paymentGateway: {
        async charge(req) {
          return { ok: true, transactionId: `tx_${req.orderId}`, paidAt: new Date() };
        },
      },
      clock: { now: () => new Date("2026-12-07T10:00:00Z") },
      ids: { nextId: (p) => `${p}_1`, nextTrackingNumber: () => "BTK-6001" },
    };

    const b2cRes = await confirmAndPayB2COrder(b2cDeps, {
      customerId: null,
      sender: makeParty("Ali", "0599111222", "Al-Rimal"),
      recipient: makeParty("Omar", "0599333444", "Tel Al-Hawa"),
      parcelBrief: "Docs",
      serviceType: "STANDARD",
      scheduleType: "IMMEDIATE",
      paymentMethod: "BANK_CARD",
      receiptUrl: receiptDataUrl,
    });
    assert.equal(b2cRes.ok, true);
    if (b2cRes.ok) {
      assert.equal(b2cRes.receipt.receiptUrl, receiptDataUrl);
      assert.equal(savedB2C[0]?.receipt?.receiptUrl, receiptDataUrl);
    }

    const b2bRes = await createB2BOrder(
      {
        operations: b2cDeps.operations,
        agreements: {
          async findActiveByMerchantId() {
            return {
              merchantId: "m1",
              merchantName: "Store 1",
              baseFee: 8,
              perKmRate: 1.5,
              expressMultiplier: 1.5,
              feePayer: "MERCHANT",
              isActive: true,
            };
          },
        },
        distanceMatrix: b2cDeps.distanceMatrix,
        paymentGateway: b2cDeps.paymentGateway,
        orders: {
          async save(o) {
            savedB2B.push(o);
          },
          async findById(id) {
            return savedB2B.find((o) => o.orderId === id) ?? null;
          },
        },
        adminNotify: { async notifyOrderReadyForPickup() {} },
        clock: b2cDeps.clock,
        ids: b2cDeps.ids,
      },
      {
        merchantId: "m1",
        customer: { name: "Sami", phone: "0599555666" },
        recipient: makeParty("Huda", "0599777888", "Al-Nasser"),
        pickupAddress: makeParty("Store 1", "0599000111", "Al-Rimal").address,
        parcelBrief: "Shoes",
        serviceType: "STANDARD",
        readinessStatus: "READY_FOR_PICKUP",
        paymentMethod: "E_WALLET",
        receiptUrl: receiptDataUrl,
      },
    );
    assert.equal(b2bRes.ok, true);
    if (b2bRes.ok) {
      assert.equal(b2bRes.order.receipt?.receiptUrl, receiptDataUrl);
    }
  });
});
