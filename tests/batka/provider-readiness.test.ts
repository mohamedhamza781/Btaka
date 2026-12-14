import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import {
  cloudflareImagesConfig,
  presentReceiptUrl,
  storeReceiptImage,
} from "../../server/adapters/cloudflare/images.ts";
import { registerSmsProvider, smsSender } from "../../server/modules/sms/sms-sender.ts";

const config = { accountId: "acc", token: "tok", accountHash: "hash", signingKey: "key" };
const image = "data:image/png;base64,iVBORw0KGgo=";

describe("Story 12: external provider readiness", () => {
  it("ac_12_1: stays disabled until every Cloudflare variable is set", async () => {
    assert.equal(cloudflareImagesConfig({ CLOUDFLARE_ACCOUNT_ID: "acc" }), null);
    assert.equal(await storeReceiptImage(image, null), image);
  });

  it("ac_12_2: uploads privately and signs links for a limited time", async () => {
    const fetchMock = mock.method(globalThis, "fetch", async () =>
      Response.json({ success: true, result: { id: "img1" } }),
    );
    const stored = await storeReceiptImage(image, config);
    const form = fetchMock.mock.calls[0]?.arguments[1]?.body as FormData;
    fetchMock.mock.restore();
    assert.equal(form.get("requireSignedURLs"), "true");
    assert.equal(stored, "https://imagedelivery.net/hash/img1/public");

    const link = new URL(presentReceiptUrl(stored, config, 0) as string);
    assert.equal(link.searchParams.get("exp"), "3600");
    assert.match(link.searchParams.get("sig") ?? "", /^[0-9a-f]{64}$/);
    assert.equal(presentReceiptUrl(image, config), image);
  });

  it("ac_12_3: keeps the receipt when the upload fails", async () => {
    const fetchMock = mock.method(globalThis, "fetch", async () => new Response("{}", { status: 500 }));
    const errors = mock.method(console, "error", () => {});
    assert.equal(await storeReceiptImage(image, config), image);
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
