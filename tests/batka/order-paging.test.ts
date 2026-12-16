import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { pageFinished } from "../../server/modules/admin/order-paging.ts";

const orders = Array.from({ length: 120 }, (_, i) => ({
  orderId: `o${i}`,
  status: i % 2 === 0 ? "DELIVERED" : "OUT_FOR_DELIVERY",
}));

describe("Story 21: dashboard paging", () => {
  it("ac_21_4 returns finished orders 50 at a time until none are left", () => {
    const first = pageFinished(orders);
    assert.equal(first.page.length, 50);
    assert.equal(first.nextCursor, "o98");
    const second = pageFinished(orders, "o98");
    assert.equal(second.page.length, 10);
    assert.equal(second.page[0].orderId, "o100");
    assert.equal(second.nextCursor, null);
    assert.deepEqual(pageFinished(orders, "unknown"), { page: [], nextCursor: null });
  });
});
