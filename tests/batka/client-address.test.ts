import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { clientAddress } from "../../server/shared/client-address.ts";

const forged = "198.51.100.9";
const real = "203.0.113.7";

describe("Story 32: trusted client address", () => {
  afterEach(() => {
    delete process.env.EDGE_SECRET;
  });

  it("ac_32_1: trusts the forwarded address when the edge secret matches", () => {
    process.env.EDGE_SECRET = "s3cret-value";
    const headers = { "x-forwarded-for": `${real}, 10.0.0.1`, "x-batka-edge": "s3cret-value" };
    assert.equal(clientAddress({ headers, ip: "10.0.0.1" }), real);
  });

  it("ac_32_2: ignores a forged address without the secret", () => {
    process.env.EDGE_SECRET = "s3cret-value";
    assert.equal(clientAddress({ headers: { "x-forwarded-for": forged }, ip: real }), real);
    assert.equal(
      clientAddress({ headers: { "x-forwarded-for": forged, "x-batka-edge": "wrong" }, ip: real }),
      real,
    );
    assert.equal(
      clientAddress({ headers: { "x-forwarded-for": forged, "x-batka-edge": ["s3cret-value"] }, ip: real }),
      real,
    );
  });

  it("ac_32_3: keeps the forwarded address when no secret is configured", () => {
    assert.equal(clientAddress({ headers: { "x-forwarded-for": forged }, ip: "10.0.0.1" }), forged);
  });
});
