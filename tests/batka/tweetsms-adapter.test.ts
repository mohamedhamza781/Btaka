import assert from "node:assert/strict";
import { test } from "node:test";
import { tweetSmsSender } from "../../server/adapters/sms/tweetsms.adapter.ts";

const config = { apiUrl: "https://tweetsms.ps/api.php", apiKey: "k", senderId: "BATKA" };

function fake(status: number, body: unknown) {
  const calls: { url: string; body: Record<string, string> }[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

test("posts JSON to the office sendsms route and accepts code 999", async () => {
  const f = fake(200, { status: "success", code: 999 });
  assert.equal(await tweetSmsSender(config, f.impl).send("0599123456", "hi"), true);
  assert.equal(f.calls[0].url, "https://tweetsms.ps/api.php/office/sendsms");
  assert.deepEqual(f.calls[0].body, { api_key: "k", sender: "BATKA", to: "0599123456", message: "hi" });
});

test("a provider error code means the message was not accepted", async () => {
  const f = fake(200, { status: "error", code: -115 });
  assert.equal(await tweetSmsSender(config, f.impl).send("0599123456", "hi"), false);
});

test("network failure resolves to false", async () => {
  const impl = (async () => { throw new Error("down"); }) as unknown as typeof fetch;
  assert.equal(await tweetSmsSender(config, impl).send("0599123456", "hi"), false);
});

test("a query string in the configured URL is ignored", async () => {
  const f = fake(200, { code: 999 });
  await tweetSmsSender({ ...config, apiUrl: "https://tweetsms.ps/api.php?comm=sendsms" }, f.impl).send("1", "x");
  assert.equal(f.calls[0].url, "https://tweetsms.ps/api.php/office/sendsms");
});
