import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { presentImage, storeImage } from "../../server/adapters/cloudflare/media.ts";
import { r2Config } from "../../server/adapters/cloudflare/r2.ts";
import { registerSmsProvider, smsSender } from "../../server/modules/sms/sms-sender.ts";

const config = { accountId: "acc", accessKeyId: "key", secretAccessKey: "secret", bucket: "batka" };
const image = "data:image/png;base64,iVBORw0KGgo=";

describe("Story 12: external provider readiness", () => {
  it("ac_12_1: stays disabled until every Cloudflare variable is set", async () => {
    assert.equal(r2Config({ R2_ACCOUNT_ID: "acc" }), null);
    assert.equal(await storeImage(image, "receipts", null), image);
  });

  it("ac_12_2: uploads privately and signs links for a limited time", async () => {
    const fetchMock = mock.method(globalThis, "fetch", async () => new Response(""));
    const stored = await storeImage(image, "receipts", config);
    fetchMock.mock.restore();
    assert.match(stored, /^https:\/\/acc\.r2\.cloudflarestorage\.com\/batka\/receipts\//);

    const link = new URL(presentImage(stored, config) as string);
    assert.equal(link.searchParams.get("X-Amz-Expires"), "7200");
    assert.match(link.searchParams.get("X-Amz-Signature") ?? "", /^[0-9a-f]{64}$/);
    assert.equal(presentImage(image, config), image);
  });

  it("ac_12_3: keeps the receipt when the upload fails", async () => {
    const fetchMock = mock.method(globalThis, "fetch", async () => new Response("{}", { status: 500 }));
    const errors = mock.method(console, "error", () => {});
    assert.equal(await storeImage(image, "receipts", config), image);
    fetchMock.mock.restore();
    errors.mock.restore();
  });

  it("ac_12_4: has no SMS sender until a provider is registered and configured", () => {
    assert.equal(smsSender({ SMS_PROVIDER: "none", SMS_API_KEY: "k" }), null);
    registerSmsProvider("test", () => ({ send: async () => true }));
    assert.equal(smsSender({ SMS_PROVIDER: "test" }), null);
    assert.ok(smsSender({ SMS_PROVIDER: "test", SMS_API_KEY: "k" }));
  });
});
