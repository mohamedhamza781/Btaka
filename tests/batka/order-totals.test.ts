import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { summarizeOrders, type OrderGroup } from "../../server/modules/admin/order-totals.ts";
import { courierOwed, merchantOwed, round2 } from "../../server/modules/finance/ledger.ts";

const statuses = ["DELIVERED", "OUT_FOR_DELIVERY", "CANCELLED", "DELIVERY_FAILED", "CREATED"];
// A fixed, uneven mix: fees such as 10.01 make per-order rounding matter.
const orders = Array.from({ length: 400 }, (_, i) => ({
  status: statuses[i % 5],
  courierId: ["c1", "c2", null][i % 3],
  merchantId: i % 4 === 0 ? "m1" : null,
  isB2B: i % 4 === 0,
  feeAmount: [10, 10.01, 13.33, 7.77][i % 7 % 4],
  driverFee: i % 11 === 0 ? 5.5 : null,
  paymentConfirmed: i % 6 < 3,
}));

/** What the database's GROUP BY returns for the same rows. */
function grouped(): OrderGroup[] {
  const map = new Map<string, OrderGroup>();
  for (const o of orders) {
    const key = JSON.stringify(o);
    const found = map.get(key);
    if (found) found.count += 1;
    else map.set(key, { ...o, count: 1 });
  }
  return [...map.values()];
}

describe("Story 23: grouped totals", () => {
  it("ac_23_2 matches an order-by-order calculation to the agora", () => {
    const ratio = 0.75;
    const totals = summarizeOrders(grouped(), ratio);
    assert.ok(grouped().length < orders.length);
    for (const id of ["c1", "c2"]) {
      const mine = orders.filter((o) => o.courierId === id);
      assert.equal(totals.couriers.get(id)?.earned, courierOwed(mine, ratio));
    }
    const merchant = orders.filter((o) => o.merchantId === "m1");
    assert.equal(totals.merchants.get("m1")?.owed, merchantOwed(merchant));
    assert.equal(totals.merchants.get("m1")?.orders, merchant.length);

    const delivered = orders.filter((o) => o.status === "DELIVERED");
    assert.equal(totals.kpis.deliveredCount, delivered.length);
    // Income counts only for orders whose payment notice was approved.
    assert.equal(
      totals.kpis.totalRevenue,
      round2(delivered.filter((o) => o.paymentConfirmed).reduce((s, o) => s + o.feeAmount, 0)),
    );
    assert.equal(totals.kpis.totalCourierDues, courierOwed(delivered, ratio));
    assert.equal(totals.b2cCount + totals.b2bCount, orders.length);
  });
});
