import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  deliverPush,
  isPushEndpoint,
  MemoryPushStore,
  usePush,
  type PushSubscriptionRecord,
} from "../../server/modules/push/push.ts";

const device = (endpoint: string, channel: PushSubscriptionRecord["channel"], targetId: string) => ({
  endpoint,
  p256dh: "k",
  auth: "a",
  channel,
  targetId,
});

const event = (channel: PushSubscriptionRecord["channel"], targetId: string | null) => ({
  id: "n1",
  channel,
  targetId,
  eventType: "X",
  titleAr: "t",
  bodyAr: "b",
  createdAt: new Date().toISOString(),
});

after(() => usePush({ sender: null, store: new MemoryPushStore() }));

describe("Story 21: web push", () => {
  it("ac_21_6 only posts to known browser push services", () => {
    assert.equal(isPushEndpoint("https://fcm.googleapis.com/fcm/send/abc"), true);
    assert.equal(isPushEndpoint("https://web.push.apple.com/abc"), true);
    assert.equal(isPushEndpoint("http://fcm.googleapis.com/abc"), false);
    assert.equal(isPushEndpoint("https://169.254.169.254/latest"), false);
    assert.equal(isPushEndpoint("https://evilpush.apple.com.example.test/x"), false);
  });

  it("ac_21_6 reaches only the owner and forgets dead devices", async () => {
    const store = new MemoryPushStore();
    const sent: string[] = [];
    usePush({
      store,
      sender: {
        async send(record) {
          sent.push(record.endpoint);
          return record.endpoint === "dead" ? "gone" : "sent";
        },
      },
    });
    await store.save(device("mine", "customer", "c1"));
    await store.save(device("dead", "customer", "c1"));
    await store.save(device("other", "customer", "c2"));
    await deliverPush(event("customer", "c1"));
    assert.deepEqual(sent.sort(), ["dead", "mine"]);
    assert.equal((await store.find("customer", "c1")).length, 1);

    sent.length = 0;
    await deliverPush(event("customer", null));
    assert.deepEqual(sent, []);

    await store.save(device("staff", "ops", "s1"));
    await deliverPush(event("ops", null));
    assert.deepEqual(sent, ["staff"]);
  });
});
