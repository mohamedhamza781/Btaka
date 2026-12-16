/**
 * Web Push (Story 21): notifications that reach a device while the app is
 * closed. Off until the VAPID keys are configured.
 */
import type { NotificationChannel, RealtimeNotificationEvent } from "../support/realtime-hub.ts";

export interface PushSubscriptionRecord {
  endpoint: string;
  p256dh: string;
  auth: string;
  channel: NotificationChannel;
  /** The account; null for staff, who share their channel. */
  targetId: string | null;
}

export interface PushStore {
  save(record: PushSubscriptionRecord): Promise<void>;
  remove(endpoint: string): Promise<void>;
  removeAccount(channel: NotificationChannel, targetId: string): Promise<void>;
  /** Subscriptions of one channel; `targetId` null means every one of them. */
  find(channel: NotificationChannel, targetId: string | null): Promise<PushSubscriptionRecord[]>;
}

export interface PushSender {
  /** Returns "gone" when the push service says the subscription no longer exists. */
  send(record: PushSubscriptionRecord, payload: string): Promise<"sent" | "gone">;
}

// The server posts to the stored URL, so only the browser vendors' services are allowed.
const PUSH_HOSTS = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  ".push.services.mozilla.com",
  ".push.apple.com",
  ".notify.windows.com",
];

export function isPushEndpoint(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.port || url.username) return false;
    return PUSH_HOSTS.some((host) =>
      host.startsWith(".") ? url.hostname.endsWith(host) : url.hostname === host,
    );
  } catch {
    return false;
  }
}

const PORTAL_PATH: Record<NotificationChannel, string> = {
  customer: "/",
  merchant: "/merchant",
  courier: "/courier",
  ops: "/ops",
  admin: "/admin",
};

export class MemoryPushStore implements PushStore {
  private readonly records = new Map<string, PushSubscriptionRecord>();

  async save(record: PushSubscriptionRecord): Promise<void> {
    this.records.set(record.endpoint, record);
  }

  async remove(endpoint: string): Promise<void> {
    this.records.delete(endpoint);
  }

  async removeAccount(channel: NotificationChannel, targetId: string): Promise<void> {
    for (const r of this.records.values()) {
      if (r.channel === channel && r.targetId === targetId) this.records.delete(r.endpoint);
    }
  }

  async find(channel: NotificationChannel, targetId: string | null): Promise<PushSubscriptionRecord[]> {
    return [...this.records.values()].filter(
      (r) => r.channel === channel && (targetId === null || r.targetId === targetId),
    );
  }
}

let store: PushStore = new MemoryPushStore();
let sender: PushSender | null = null;

export function usePush(next: { store?: PushStore; sender?: PushSender | null }): void {
  if (next.store) store = next.store;
  if (next.sender !== undefined) sender = next.sender;
}

export const pushSubscriptions = (): PushStore => store;

/** Sends one notification to the subscribed devices of its audience. */
export async function deliverPush(event: RealtimeNotificationEvent): Promise<void> {
  if (!sender) return;
  const isPrivate = event.channel === "customer" || event.channel === "merchant";
  if (isPrivate && !event.targetId) return;
  // Staff subscriptions carry no account, so staff events reach the whole channel.
  const isStaff = event.channel === "admin" || event.channel === "ops";
  const records = await store.find(event.channel, isStaff ? null : (event.targetId ?? null));
  const payload = JSON.stringify({
    id: event.id,
    title: event.titleAr,
    body: event.bodyAr,
    url: PORTAL_PATH[event.channel],
  });
  await Promise.all(
    records.map(async (record) => {
      try {
        if ((await sender!.send(record, payload)) === "gone") await store.remove(record.endpoint);
      } catch (error) {
        console.error("[push] not delivered", error instanceof Error ? error.message : error);
      }
    }),
  );
}
