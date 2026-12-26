import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Response } from "express";
import {
  CUSTOMER_RENEW_AFTER_MS,
  MAX_SESSION_TTL_MS,
  SESSION_TTL_MS,
  startSession,
} from "../../server/modules/iam/session.ts";

function capture() {
  const calls: Array<{ name: string; options: { maxAge: number } }> = [];
  const res = {
    cookie(name: string, _value: string, options: { maxAge: number }) {
      calls.push({ name, options });
    },
  } as unknown as Response;
  return { res, calls };
}

describe("customer session lifetime", () => {
  it("a customer stays signed in far longer than the ordinary session, until they sign out", () => {
    const { res, calls } = capture();
    startSession(res, "customer", "cus_1");
    assert.ok(calls[0].options.maxAge > 300 * 24 * 3600 * 1000);
    assert.ok(calls[0].options.maxAge > SESSION_TTL_MS * 100);
  });

  it("revocation markers outlive the longest customer session", () => {
    const { res, calls } = capture();
    startSession(res, "customer", "cus_1");
    assert.ok(MAX_SESSION_TTL_MS >= calls[0].options.maxAge);
  });

  it("other roles keep their own lifetimes", () => {
    const { res, calls } = capture();
    startSession(res, "merchant", "m_1");
    assert.equal(calls[0].options.maxAge, SESSION_TTL_MS);
  });

  it("a courier also stays signed in until they sign out", () => {
    const { res, calls } = capture();
    startSession(res, "courier", "cr_1");
    assert.equal(calls[0].options.maxAge, MAX_SESSION_TTL_MS);
  });

  it("an open app renews a customer session older than a week", () => {
    assert.equal(CUSTOMER_RENEW_AFTER_MS, 7 * 24 * 3600 * 1000);
  });
});
