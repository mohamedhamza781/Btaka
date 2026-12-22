import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { merchantSettlementOwed, summarizeOrders, type OrderGroup } from "../../server/modules/admin/order-totals.ts";

const group = (over: Partial<OrderGroup>): OrderGroup => ({
  status: "DELIVERED",
  courierId: "c1",
  merchantId: "m1",
  isB2B: true,
  feeAmount: 10,
  parcelValue: 0,
  driverFee: null,
  paymentConfirmed: true,
  count: 1,
  ...over,
});

describe("Merchant settlement by mode", () => {
  it("counts the goods value of delivered orders only", () => {
    const totals = summarizeOrders(
      [
        group({ parcelValue: 50, count: 3 }),
        group({ status: "CANCELLED", parcelValue: 80 }),
        group({ status: "OUT_FOR_DELIVERY", parcelValue: 40 }),
      ],
      0.75,
    );
    assert.equal(totals.merchants.get("m1")?.parcels, 150);
  });

  it("settles delivery fees only when the store pays for delivery alone", () => {
    const totals = summarizeOrders([group({ parcelValue: 100, paymentConfirmed: false })], 0.75);
    assert.equal(merchantSettlementOwed(totals.merchants.get("m1"), "DELIVERY_ONLY"), 10);
  });

  it("settles the collected parcels net of unpaid fees when the platform collects them", () => {
    const totals = summarizeOrders([group({ parcelValue: 100, paymentConfirmed: false })], 0.75);
    assert.equal(merchantSettlementOwed(totals.merchants.get("m1"), "PARCEL_AND_DELIVERY"), 90);
  });

  it("never settles a negative amount", () => {
    const totals = summarizeOrders([group({ parcelValue: 5, paymentConfirmed: false })], 0.75);
    assert.equal(merchantSettlementOwed(totals.merchants.get("m1"), "PARCEL_AND_DELIVERY"), 0);
  });

  it("owes nothing to a store with no orders", () => {
    assert.equal(merchantSettlementOwed(undefined, "PARCEL_AND_DELIVERY"), 0);
  });
});
