import { describe, it } from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = ""; // in-memory mode

function runHandler(error: Error & { code?: string }) {
  return import("../../server/shared/http-errors.ts").then(({ errorHandler }) => {
    const out: { status: number; body: Record<string, unknown> } = { status: 0, body: {} };
    const res = {
      locals: { requestId: "test" },
      headersSent: false,
      status(code: number) {
        out.status = code;
        return this;
      },
      json(body: Record<string, unknown>) {
        out.body = body;
        return this;
      },
    };
    errorHandler(error, { method: "PATCH", path: "/x" } as never, res as never, () => undefined);
    return out;
  });
}

describe("A record that does not exist is a 404, not a server error", () => {
  it("maps the database's record-not-found error to 404 and keeps other database errors at 500", async () => {
    const notFound = Object.assign(new Error("Record to update not found"), { name: "PrismaClientKnownRequestError", code: "P2025" });
    const missing = await runHandler(notFound);
    assert.equal(missing.status, 404);
    assert.equal(missing.body.ok, false);

    const other = Object.assign(new Error("Unique constraint failed"), { name: "PrismaClientKnownRequestError", code: "P2002" });
    assert.equal((await runHandler(other)).status, 500);
  });

  it("answers 404 for a store asking for a chat attachment it does not have, and 200 for its own", async () => {
    const { createApp } = await import("../../server/app.ts");
    const server = createApp().listen(0);
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Expected numeric port");
    const base = `http://127.0.0.1:${addr.port}`;
    const json = { "Content-Type": "application/json" };
    try {
      const login = await fetch(`${base}/api/auth/login`, {
        method: "POST",
        headers: json,
        body: JSON.stringify({ role: "merchant", identifier: "store@example.test", password: "123456" }),
      });
      const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
      const headers = { ...json, Cookie: cookie };
      assert.equal((await fetch(`${base}/api/b2b/chat/msg_nope/attachment`, { headers })).status, 404);

      const png = "data:image/png;base64,iVBORw0KGgo=";
      const sent = await fetch(`${base}/api/b2b/chat`, { method: "POST", headers, body: JSON.stringify({ text: "فاتورة", attachment: png }) });
      assert.equal(sent.status, 201);
      const id = (await sent.json()).message.id as string;
      const own = await fetch(`${base}/api/b2b/chat/${id}/attachment`, { headers });
      assert.equal(own.status, 200);
      assert.equal((await own.json()).attachment, png);
    } finally {
      server.close();
    }
  });
});
