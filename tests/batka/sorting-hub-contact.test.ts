import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = ""; // in-memory mode

describe("Sorting points keep an address and a contact phone", () => {
  it("stores them on create, edits them, and rejects a bad phone or an unknown point", async () => {
    const { createApp } = await import("../../server/app.ts");
    const server = createApp().listen(0);
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
    const base = `http://127.0.0.1:${addr.port}`;
    const login = await fetch(`${base}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "admin", identifier: "ops@example.test", password: "123456" }),
    });
    const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const call = async (method: string, path: string, body?: unknown) => {
      const res = await fetch(`${base}${path}`, {
        method,
        headers: { "Content-Type": "application/json", Cookie: cookie },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, any> };
    };

    try {
      const created = await call("POST", "/api/admin/sorting-hubs", {
        name: "Hub-Contact",
        governorate: "GAZA",
        address: "Omar Al-Mukhtar St, next to the pharmacy",
        contactName: "Ahmad",
        phone: "0599123456",
      });
      assert.equal(created.status, 201);
      assert.equal(created.json.hub.address, "Omar Al-Mukhtar St, next to the pharmacy");
      assert.equal(created.json.hub.phone, "0599123456");
      assert.equal(created.json.hub.contactName, "Ahmad");
      const id = created.json.hub.id as string;

      const edited = await call("PATCH", `/api/admin/sorting-hubs/${id}`, { address: "New address", phone: "", contactName: "Sami" });
      assert.equal(edited.status, 200);
      assert.equal(edited.json.hub.address, "New address");
      assert.equal(edited.json.hub.phone, "");
      assert.equal(edited.json.hub.contactName, "Sami");

      const badPhone = await call("PATCH", `/api/admin/sorting-hubs/${id}`, { phone: "abc" });
      assert.equal(badPhone.status, 400);

      const missing = await call("PATCH", "/api/admin/sorting-hubs/no_such_hub", { address: "x" });
      assert.equal(missing.status, 404);

      const overview = await call("GET", "/api/admin/overview");
      const hub = (overview.json.sortingHubs as Array<{ id: string; address: string }>).find((h) => h.id === id);
      assert.equal(hub?.address, "New address");
    } finally {
      server.close();
    }
  });
});
