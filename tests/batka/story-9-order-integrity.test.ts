import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { confirmAndPayB2COrder } from "../../server/modules/orders/create-b2c-order.ts";
import { guestCustomerId } from "../../server/modules/support/complaints-and-notify.ts";
import { makeAddress, sharedPorts } from "../../server/shared/store.ts";

describe("Order integrity", () => {
  it("charges exactly the fixed zone fee that is stored on the order", async () => {
    let charged = 0;
    const result = await confirmAndPayB2COrder(
      {
        ...sharedPorts,
        orders: { save: async () => {}, findByTrackingNumber: async () => null },
        zonePricing: { findFixedFee: async () => 33 },
        paymentGateway: {
          async charge(req: { amount: number }) {
            charged = req.amount;
            return { ok: true as const, transactionId: "tx_1", paidAt: new Date() };
          },
        },
      },
      {
        customerId: null,
        sender: { name: "A", phone: "0599111222", address: makeAddress("GAZA", "Rimal", "St 1") },
        recipient: { name: "B", phone: "0599333444", address: makeAddress("GAZA", "Nasr", "St 2") },
        parcelBrief: "Docs",
        serviceType: "STANDARD",
        scheduleType: "IMMEDIATE",
        paymentMethod: "BANK_CARD",
      },
    );
    assert.ok(result.ok);
    assert.equal(charged, 33);
    assert.equal(result.order.quote.feeAmount, 33);
    assert.equal(result.receipt.amount, 33);
  });

  it("keeps the guest phone on complaints and never accepts an account id", () => {
    assert.equal(guestCustomerId("guest_0599111222"), "guest_0599111222");
    assert.equal(guestCustomerId("cmabc123realcustomer"), "guest_anon");
    assert.equal(guestCustomerId(undefined), "guest_anon");
  });
});
