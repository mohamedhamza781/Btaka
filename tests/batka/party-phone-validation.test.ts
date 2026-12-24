import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { party } from "../../server/shared/validation.ts";

const address = { governorate: "GAZA", city: "Gaza", area: "Rimal", neighborhood: "Rimal", details: "d" };

describe("Order party phone validation", () => {
  it("accepts local and international phone formats", () => {
    for (const phone of ["0592100001", "+970 592 100 001", "(059) 210-0001"]) {
      assert.ok(party.safeParse({ name: "A", phone, address }).success, phone);
    }
  });

  it("rejects phones that are too short or contain letters", () => {
    for (const phone of ["1", "12345", "abcdefgh", "059210000x", ""]) {
      assert.equal(party.safeParse({ name: "A", phone, address }).success, false, phone);
    }
  });
});
