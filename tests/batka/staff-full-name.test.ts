import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = ""; // in-memory mode

describe("staff accounts carry the person's name", () => {
  it("refuses a new staff account without a name and returns the name when given", async () => {
    const { createApp } = await import("../../server/app.ts");
    const server = createApp().listen(0);
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
    const base = `http://127.0.0.1:${addr.port}`;
    try {
      const login = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "admin", identifier: "ops@example.test", password: "123456" }),
      });
      const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
      const create = (body: Record<string, unknown>) =>
        fetch(`${base}/api/admin/staff`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: cookie },
          body: JSON.stringify({ email: "named@example.test", password: "12345678", roleName: "Ops", permissions: ["dispatch:assign"], ...body }),
        });

      const missing = await create({});
      assert.equal(missing.status, 400);
      const tooShort = await create({ fullName: "ا" });
      assert.equal(tooShort.status, 400);

      const ok = await create({ fullName: "أحمد محمود" });
      assert.equal(ok.status, 201);
      assert.equal(((await ok.json()) as { staff: { fullName: string } }).staff.fullName, "أحمد محمود");
    } finally {
      server.close();
    }
  });
});
