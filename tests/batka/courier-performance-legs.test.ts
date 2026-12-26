import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { summarizeCouriers, type CourierProfile } from "../../server/modules/dispatch/performance.ts";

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

describe("Courier report earnings include pickup legs", () => {
  it("adds what a courier earned carrying parcels to a sorting point, without counting a delivery", () => {
    const rows = summarizeCouriers(
      [courier("a"), courier("b")],
      [{ orderId: "1", courierId: "a", outcome: "DELIVERED", earned: 7.5 }],
      [],
      new Map([["a", 4.25], ["b", 10]]),
    );
    const byId = new Map(rows.map((r) => [r.courierId, r]));
    assert.equal(byId.get("a")?.earned, 11.75);
    assert.equal(byId.get("a")?.delivered, 1);
    // A courier who only carried parcels to sorting earns, but has no delivery counted.
    assert.equal(byId.get("b")?.earned, 10);
    assert.equal(byId.get("b")?.delivered, 0);
  });
});
