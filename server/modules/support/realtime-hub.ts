import { deliverPush } from "../push/push.ts";
import type { Request, Response } from "express";

export type NotificationChannel = "customer" | "merchant" | "courier" | "ops" | "admin";

/** Channels whose events belong to one account and are never broadcast. */
export const PRIVATE_CHANNELS: ReadonlySet<NotificationChannel> = new Set(["customer", "merchant"]);

export interface RealtimeNotificationEvent {
  id: string;
  channel: NotificationChannel;
  targetId?: string | null;
  eventType: string;
  titleAr: string;
  bodyAr: string;
  orderId?: string;
  trackingNumber?: string;
  createdAt: string;
}

interface Subscriber {
  id: string;
  channel: NotificationChannel;
  targetId: string | null;
  res: Response;
}

/** Durable history. Without one, the list lives in memory only. */
export interface NotificationStore {
  add(event: RealtimeNotificationEvent): Promise<void>;
  list(channel: NotificationChannel, targetId?: string | null): Promise<RealtimeNotificationEvent[]>;
}

let store: NotificationStore | null = null;

export function useNotificationStore(next: NotificationStore): void {
  store = next;
}

export async function loadNotificationHistory(
  channel: NotificationChannel,
  targetId?: string | null,
): Promise<RealtimeNotificationEvent[]> {
  return store ? store.list(channel, targetId) : listNotificationHistory(channel, targetId);
}

const subscribers = new Map<string, Subscriber>();
const notificationHistory: RealtimeNotificationEvent[] = [];
let seq = 0;

/**
 * Lists recent notifications for a channel (and optional targetId) so users
 * can view missed notifications inside the in-app bell drawer.
 */
export function listNotificationHistory(
  channel: NotificationChannel,
  targetId?: string | null,
): RealtimeNotificationEvent[] {
  return notificationHistory.filter((ev) => {
    if (ev.channel !== channel) return false;
    // Customer events are private: only an exact owner match is visible.
    if (PRIVATE_CHANNELS.has(channel)) return Boolean(targetId) && ev.targetId === targetId;
    if (ev.targetId && targetId && ev.targetId !== targetId) return false;
    return true;
  });
}

/**
 * Registers a Server-Sent Events (SSE) client for real-time order and dispatch push notifications.
 */
export function registerNotificationStream(
  req: Request,
  res: Response,
  channel: NotificationChannel,
  targetId: string | null,
): void {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  // One person cannot hold unlimited open streams: the oldest ones are closed first.
  const cap = channel === "admin" || channel === "ops" ? 30 : 5;
  const mine = [...subscribers.values()].filter((s) => s.channel === channel && s.targetId === targetId);
  for (const old of mine.slice(0, Math.max(0, mine.length - cap + 1))) {
    subscribers.delete(old.id);
    old.res.end();
  }

  const subId = `sub_${++seq}_${Date.now()}`;
  subscribers.set(subId, { id: subId, channel, targetId, res });

  res.write(`data: ${JSON.stringify({ type: "CONNECTED", channel, subId })}\n\n`);

  const heartbeat = setInterval(() => {
    res.write(": ping\n\n");
  }, 25_000);

  req.on("close", () => {
    clearInterval(heartbeat);
    subscribers.delete(subId);
  });
}

/** An identical notice for the same order and audience inside this window is a repeat, not news. */
const REPEAT_WINDOW_MS = 8_000;
const recentNotices = new Map<string, number>();

function isRepeatedNotice(input: Omit<RealtimeNotificationEvent, "id" | "createdAt">): boolean {
  const now = Date.now();
  for (const [key, at] of recentNotices) {
    if (now - at > REPEAT_WINDOW_MS) recentNotices.delete(key);
  }
  const key = [input.channel, input.targetId ?? "", input.eventType, input.orderId ?? "", input.titleAr, input.bodyAr].join("|");
  if (recentNotices.has(key)) return true;
  recentNotices.set(key, now);
  return false;
}

/**
 * Broadcasts a real-time notification event to matching connected SSE subscribers.
 */
export function publishNotification(
  input: Omit<RealtimeNotificationEvent, "id" | "createdAt">,
): void {
  if (isRepeatedNotice(input)) return;
  const event: RealtimeNotificationEvent = {
    ...input,
    // The random part keeps ids unique across restarts and instances.
    id: `ntf_${Date.now()}_${++seq}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  };

  // A failed write must never block the live message.
  void store?.add(event).catch((error) => console.error("[notifications] not saved", error));
  void deliverPush(event).catch((error) => console.error("[push] failed", error));
  notificationHistory.unshift(event);
  if (notificationHistory.length > 200) {
    notificationHistory.length = 200;
  }

  const payload = `data: ${JSON.stringify(event)}\n\n`;
  for (const sub of subscribers.values()) {
    if (sub.channel !== event.channel) continue;
    if (PRIVATE_CHANNELS.has(event.channel) && sub.targetId !== event.targetId) continue;
    if (event.targetId && sub.targetId && sub.targetId !== event.targetId) {
      continue;
    }
    sub.res.write(payload);
  }
}

/**
 * Tells connected dashboards that data changed so they reload (Story 19). It
 * carries no data and is not stored; private channels need an exact target.
 */
export function publishRefresh(channel: NotificationChannel, targetId?: string | null): void {
  const payload = `data: ${JSON.stringify({ type: "REFRESH" })}\n\n`;
  for (const sub of subscribers.values()) {
    if (sub.channel !== channel) continue;
    if (PRIVATE_CHANNELS.has(channel) && sub.targetId !== targetId) continue;
    sub.res.write(payload);
  }
}
