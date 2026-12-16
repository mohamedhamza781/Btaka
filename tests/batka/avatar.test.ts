import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";

process.env.DATABASE_URL = ""; // force in-memory mode, overriding any .env file

let server: Server;
let base = "";

before(async () => {
  const { createApp } = await import("../../server/app.ts");
  server = createApp().listen(0);
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
  base = `http://127.0.0.1:${addr.port}`;
});

after(() => server.close());

const call = (path: string, method = "GET", body?: unknown, cookie = "") =>
  fetch(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: body ? JSON.stringify(body) : undefined,
  });

describe("Story 24: profile photo", () => {
  it("ac_24_1 to 24_3: the owner stores a small image, and only the owner", async () => {
    const phone = "0594000001";
    await call("/api/auth/customer/send-otp", "POST", { phone });
    const verified = await call("/api/auth/customer/verify-otp", "POST", { phone, otp: "1234" });
    const { resetToken } = (await verified.json()) as { resetToken: string };
    const done = await call("/api/auth/customer/complete-profile", "POST", {
      phone, resetToken, name: "زبون", password: "12345678", governorate: "GAZA", area: "الرمال", details: "عنوان تجربة",
    });
    const cookie = (done.headers.get("set-cookie") ?? "").split(";")[0];
    const image = "data:image/jpeg;base64,/9j/4AAQ";
    const path = "/api/auth/customer/avatar";

    assert.equal((await call(path, "PUT", { image })).status, 401);
    assert.equal((await call(path, "PUT", { image: "data:image/svg+xml;base64,AAAA" }, cookie)).status, 400);
    const huge = `data:image/jpeg;base64,${"A".repeat(95_000)}`;
    assert.equal((await call(path, "PUT", { image: huge }, cookie)).status, 400);

    assert.equal((await call(path, "PUT", { image }, cookie)).status, 200);
    const read = async () => ((await (await call(path, "GET", undefined, cookie)).json()) as { url: string | null }).url;
    assert.equal(await read(), image);
    assert.equal((await call(path, "PUT", { image: "" }, cookie)).status, 200);
    assert.equal(await read(), null);
  });
});
