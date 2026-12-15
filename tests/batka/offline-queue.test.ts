import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createOutbox, sendOrder, type QueuedOrder } from "../../client/src/utils/outbox.ts";

const memory = () => {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
};
const item = (id: string): QueuedOrder => ({
  requestId: id, kind: "b2c", url: "/api/b2c/orders", body: { a: 1 }, summary: "طرد", queuedAt: "2026-12-15T00:00:00Z",
});
const reply = (status: number, body: object) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

describe("Story 18: weak and missing connections", () => {
  it("ac_18_2: keeps a queued order once and removes it when sent", () => {
    const box = createOutbox(memory());
    assert.equal(box.add(item("r1")), true);
    box.add(item("r1"));
    assert.equal(box.list().length, 1);
    box.remove("r1");
    assert.equal(box.list().length, 0);
  });

  it("ac_18_2: reports a device that cannot store the order", () => {
    const full = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
    assert.equal(createOutbox(full).add(item("r1")), false);
  });

  it("ac_18_2_and_3: retries faults and busy answers, never a refusal", async () => {
    const down = (async () => { throw new TypeError("fetch failed"); }) as typeof fetch;
    assert.equal((await sendOrder(item("r1"), down)).state, "retry");
    for (const status of [500, 502, 503, 429, 409]) {
      assert.equal((await sendOrder(item("r1"), reply(status, { ok: false }))).state, "retry", String(status));
    }
    const refused = await sendOrder(item("r1"), reply(400, { ok: false, messageAr: "غير صالح" }));
    assert.deepEqual(refused, { state: "rejected", messageAr: "غير صالح" });
    assert.equal((await sendOrder(item("r1"), reply(201, { ok: true, order: {} }))).state, "sent");
  });

  it("ac_18_1: every send carries the request id", async () => {
    let seen = "";
    const spy = (async (_url: string, init?: RequestInit) => { seen = String(init?.body); return new Response("{\"ok\":true}"); }) as typeof fetch;
    await sendOrder(item("req-9"), spy);
    assert.equal(JSON.parse(seen).requestId, "req-9");
  });

  it("ac_18_3: a refused order is marked and not retried", () => {
    const box = createOutbox(memory());
    box.add(item("r1"));
    box.markRejected("r1", "السبب");
    assert.equal(box.list()[0]?.error, "السبب");
  });
});
