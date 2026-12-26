import type { SmsConfig, SmsSender } from "../../modules/sms/sms-sender.ts";

const DEFAULT_BASE = "https://tweetsms.ps/api.php";
const TIMEOUT_MS = 10_000;

/**
 * TweetSMS adapter (JSON API). The key travels in the request body, there is
 * no auth header. Success is `code: 999`. The raw provider code is logged
 * without the key or the phone number.
 */
export function tweetSmsSender(config: SmsConfig, fetchImpl: typeof fetch = fetch): SmsSender {
  const base = (config.apiUrl || DEFAULT_BASE).replace(/\/+$/, "").replace(/\?.*$/, "");
  const url = `${base}/office/sendsms`;
  return {
    async send(phone, message) {
      try {
        const res = await fetchImpl(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            api_key: config.apiKey,
            sender: config.senderId,
            to: phone,
            message,
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        const body = (await res.json().catch(() => null)) as { code?: number | string } | null;
        const ok = res.ok && Number(body?.code) === 999;
        if (!ok) console.error(`[sms] tweetsms rejected the message (code ${body?.code ?? res.status})`);
        return ok;
      } catch {
        console.error("[sms] tweetsms request failed");
        return false;
      }
    },
  };
}
