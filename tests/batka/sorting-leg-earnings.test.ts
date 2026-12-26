import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { summarizeOrders, type OrderGroup } from "../../server/modules/admin/order-totals.ts";

const delivered = (over: Partial<OrderGroup> = {}): OrderGroup => ({
  status: "DELIVERED",
  courierId: "c2",
  merchantId: null,
  isB2B: false,
  feeAmount: 20,
  driverFee: 6,
  paymentConfirmed: true,
  count: 1,
  ...over,
});

describe("Pickup legs to a sorting point count as courier earnings", () => {
  it("adds the leg fee to the courier who carried it, next to the delivery courier's own fee", () => {
    const totals = summarizeOrders([delivered()], 0.75, new Map([["c1", 8]]));
    assert.equal(totals.couriers.get("c1")?.earned, 8);
    assert.equal(totals.couriers.get("c2")?.earned, 6);
  });

  it("adds to what the same courier earned by delivering, and lowers the platform commission", () => {
    const without = summarizeOrders([delivered({ courierId: "c1" })], 0.75);
    const withLeg = summarizeOrders([delivered({ courierId: "c1" })], 0.75, new Map([["c1", 8]]));
    assert.equal(withLeg.couriers.get("c1")?.earned, 14);
    assert.equal(withLeg.kpis.totalCourierDues, without.kpis.totalCourierDues + 8);
    assert.equal(withLeg.kpis.platformCommission, without.kpis.platformCommission - 8);
  });

  it("changes nothing without leg fees", () => {
    assert.equal(summarizeOrders([delivered()], 0.75).couriers.get("c2")?.earned, 6);
  });
});
