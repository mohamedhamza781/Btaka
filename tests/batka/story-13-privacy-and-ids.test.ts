import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ExpiringStore } from "../../server/modules/iam/expiring-store.ts";
import {
  listNotificationHistory,
  publishNotification,
} from "../../server/modules/support/realtime-hub.ts";
import { nextId, nextTracking } from "../../server/shared/store.ts";

describe("Privacy and identifiers", () => {
  it("expires one-time codes", () => {
    let now = 0;
    const store = new ExpiringStore(1000, () => now);
    store.set("k", "1234");
    assert.equal(store.get("k"), "1234");
    now = 1001;
    assert.equal(store.get("k"), undefined);
  });

  it("shows a customer only the notifications addressed to them", () => {
    const base = { eventType: "X", titleAr: "t", bodyAr: "b" };
    publishNotification({ ...base, channel: "customer", targetId: "cust_a" });
    publishNotification({ ...base, channel: "customer" });
    assert.equal(listNotificationHistory("customer", "cust_a").length, 1);
    assert.equal(listNotificationHistory("customer", "cust_b").length, 0);
  });

  it("generates unpredictable, unique ids that fit the validators", () => {
    const tracking = new Set(Array.from({ length: 500 }, nextTracking));
    assert.equal(tracking.size, 500);
    for (const value of tracking) assert.match(value, /^BTK-[A-HJ-NP-Z2-9]{8}$/);
    assert.match(nextId("ord"), /^ord_[a-f0-9]{32}$/);
  });
});
