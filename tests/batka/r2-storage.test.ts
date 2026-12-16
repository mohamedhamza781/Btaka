import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { presignGet, r2Config, signStoredImage } from "../../server/adapters/cloudflare/r2.ts";
import { presentImage, storeImage } from "../../server/adapters/cloudflare/media.ts";

const config = { accountId: "acc", accessKeyId: "AKID", secretAccessKey: "secret", bucket: "batka" };
const image = "data:image/jpeg;base64,/9j/4AAQ";

describe("Story 22: R2 image storage", () => {
  it("ac_22_1 signs exactly like the published AWS example", () => {
    const url = presignGet({
      host: "examplebucket.s3.amazonaws.com",
      path: "/test.txt",
      region: "us-east-1",
      accessKeyId: "AKIAIOSFODNN7EXAMPLE",
      secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      now: Date.UTC(2013, 4, 24),
      expiresSeconds: 86400,
    });
    assert.equal(
      new URL(url).searchParams.get("X-Amz-Signature"),
      "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404",
    );
  });

  it("ac_22_2 stays off until all four variables are set", async () => {
    assert.equal(r2Config({ R2_ACCOUNT_ID: "a", R2_ACCESS_KEY_ID: "b", R2_BUCKET: "c" }), null);
    assert.equal(await storeImage(image, "ads", null), image);
  });

  it("ac_22_3 uploads with a signed request and stores the private address", async () => {
    const fetchMock = mock.method(globalThis, "fetch", async () => new Response(""));
    const stored = await storeImage(image, "receipts", config);
    const [url, init] = fetchMock.mock.calls[0].arguments as [string, RequestInit];
    fetchMock.mock.restore();
    assert.match(stored, /^https:\/\/acc\.r2\.cloudflarestorage\.com\/batka\/receipts\/[0-9a-f-]+\.jpg$/);
    assert.equal(url, stored);
    assert.equal(init.method, "PUT");
    assert.match(
      (init.headers as Record<string, string>).Authorization,
      /^AWS4-HMAC-SHA256 Credential=AKID\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
    );
  });

  it("ac_22_4 signs only its own addresses, with one stable link per hour", () => {
    const stored = "https://acc.r2.cloudflarestorage.com/batka/ads/x.png";
    const hour = Date.UTC(2026, 11, 16, 10);
    assert.equal(signStoredImage(stored, config, hour + 1000), signStoredImage(stored, config, hour + 3_500_000));
    assert.equal(new URL(signStoredImage(stored, config, hour) as string).searchParams.get("X-Amz-Expires"), "7200");
    assert.equal(presentImage(image, config), image);
    assert.equal(presentImage("https://example.test/a.png", config), "https://example.test/a.png");
  });

  it("ac_22_5 keeps the image when the upload fails", async () => {
    const fetchMock = mock.method(globalThis, "fetch", async () => new Response("no", { status: 403 }));
    const errors = mock.method(console, "error", () => {});
    assert.equal(await storeImage(image, "invoices", config), image);
    fetchMock.mock.restore();
    errors.mock.restore();
  });
});
