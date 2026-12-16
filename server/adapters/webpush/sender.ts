import webpush from "web-push";
import type { PushSender, PushSubscriptionRecord } from "../../modules/push/push.ts";

/** Null until both VAPID keys are set, so the feature stays off by default. */
export function createWebPushSender(env: NodeJS.ProcessEnv = process.env): PushSender | null {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = env;
  if (!publicKey || !privateKey) return null;
  const subject = env.VAPID_SUBJECT || "https://btaka.vercel.app";
  return {
    async send(record: PushSubscriptionRecord, payload: string) {
      try {
        await webpush.sendNotification(
          { endpoint: record.endpoint, keys: { p256dh: record.p256dh, auth: record.auth } },
          payload,
          { vapidDetails: { subject, publicKey, privateKey }, TTL: 60 * 60 * 12, timeout: 10_000 },
        );
        return "sent";
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) return "gone";
        throw error;
      }
    },
  };
}
