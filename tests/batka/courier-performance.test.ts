import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { periodRange, summarizeCouriers, type CourierProfile } from "../../server/modules/dispatch/performance.ts";

const courier = (courierId: string): CourierProfile => ({
  courierId,
  name: courierId,
  phone: "",
  zone: "",
  vehicleType: "CAR",
  isActive: true,
  isAvailable: true,
  shiftStart: "08:00",
  shiftEnd: "16:00",
  activeTaskCount: 0,
});

describe("Story 29: couriers section", () => {
  it("ac_29_1: periods start at midnight in Gaza", () => {
    const day = periodRange("day", "2026-01-15");
    assert.equal(day.from.toISOString(), "2026-01-14T22:00:00.000Z");
    assert.equal(day.to.toISOString(), "2026-01-15T22:00:00.000Z");
    assert.equal(periodRange("month", "2026-12-16").to.toISOString(), "2026-12-31T22:00:00.000Z");
    assert.equal(periodRange("year", "2026-06-01").from.toISOString(), "2025-12-31T22:00:00.000Z");
  });

  it("ac_29_2: ranks by rating and counts each delivery once", () => {
    const rows = summarizeCouriers(
      [courier("a"), courier("b")],
      [
        { orderId: "1", courierId: "a", outcome: "DELIVERED", earned: 7.5 },
        { orderId: "1", courierId: "a", outcome: "DELIVERED", earned: 7.5 },
        { orderId: "2", courierId: "b", outcome: "DELIVERED", earned: 9 },
        { orderId: "3", courierId: "b", outcome: "DELIVERY_FAILED", earned: 9 },
      ],
      [
        { orderId: "1", stars: 4, courierStars: 3, comment: "late" },
        { orderId: "2", stars: 5, courierStars: 5, comment: "" },
      ],
    );
    assert.deepEqual(rows.map((r) => r.courierId), ["b", "a"]);
    assert.deepEqual([rows[0].delivered, rows[0].failed, rows[0].earned, rows[0].rating], [1, 1, 9, 5]);
    assert.deepEqual([rows[1].delivered, rows[1].earned, rows[1].comments.length], [1, 7.5, 1]);
  });
});
