import { enablePush } from "../utils/push.ts";
import { useEffect, useState } from "react";
import { REFRESH_EVENT } from "./useLiveRefresh.ts";

export interface PushEventData {
  id: string;
  eventType: string;
  titleAr: string;
  bodyAr: string;
  orderId?: string;
  trackingNumber?: string;
  createdAt: string;
}

/**
 * Registers PWA Service Worker, subscribes to real-time SSE notifications,
 * and triggers browser/PWA push notifications when granted.
 */
export function useRealtimeNotifications(
  channel: "customer" | "merchant" | "courier" | "ops" | "admin",
  targetId: string | null | undefined,
  onEvent: (event: PushEventData) => void,
) {
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    typeof Notification !== "undefined" ? Notification.permission : "default",
  );
  const [notifications, setNotifications] = useState<PushEventData[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (channel === "customer" && !targetId) return;
    const params = new URLSearchParams({ channel });
    if (targetId) params.set("targetId", targetId);

    const seen = new Set<string>();
    /** Loads the stored notifications; on a catch-up, announces ones missed while offline. */
    const loadHistory = async (catchUp: boolean) => {
      try {
        const res = await fetch(`/api/notifications/history?${params.toString()}`);
        const data = await res.json();
        if (data.ok && Array.isArray(data.notifications)) {
          const list = data.notifications as PushEventData[];
          const missed = list.filter((n) => !seen.has(n.id));
          list.forEach((n) => seen.add(n.id));
          setNotifications(list);
          setUnreadCount((c) => (catchUp ? c + missed.length : list.length));
          if (catchUp && missed.length > 0) onEvent(missed[0]);
        }
      } catch {
        // Ignore history fetch error
      }
    };
    void loadHistory(false);

    const source = new EventSource(`/api/notifications/stream?${params.toString()}`);
    let opened = 0;
    // The stream reconnects by itself; events that fired meanwhile are fetched here.
    source.onopen = () => {
      opened += 1;
      if (opened > 1) {
        void loadHistory(true);
        window.dispatchEvent(new Event(REFRESH_EVENT)); // anything may have changed while it was down
      }
    };
    const onOnline = () => void loadHistory(true);
    window.addEventListener("online", onOnline);
    source.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(msg.data) as PushEventData & { type?: string };
        if (parsed.type === "CONNECTED") return;
        if (parsed.type === "REFRESH") {
          window.dispatchEvent(new Event(REFRESH_EVENT));
          return;
        }
        seen.add(parsed.id);
        // A notice already says something changed; the separate signal can arrive late behind proxies.
        window.dispatchEvent(new Event(REFRESH_EVENT));
        setNotifications((prev) =>
          prev.some((n) => n.id === parsed.id) ? prev : [parsed, ...prev].slice(0, 50),
        );
        setUnreadCount((c) => c + 1);
        onEvent(parsed);

        // While the app is open the in-app notice already shows; a system banner as well would be a repeat.
        const appVisible = typeof document !== "undefined" && document.visibilityState === "visible";
        if (!appVisible && typeof Notification !== "undefined" && Notification.permission === "granted") {
          if ("serviceWorker" in navigator) {
            void navigator.serviceWorker.ready.then((reg) => {
              void reg.showNotification(parsed.titleAr, {
                body: parsed.bodyAr,
                icon: "/batka-logo-blue.png",
                dir: "rtl",
                lang: "ar",
                tag: parsed.id,
              });
            });
          } else {
            new Notification(parsed.titleAr, { body: parsed.bodyAr, icon: "/batka-logo-blue.png" });
          }
        }
      } catch {
        // Ignore malformed SSE payload
      }
    };

    return () => {
      window.removeEventListener("online", onOnline);
      source.close();
    };
  }, [channel, targetId]);

  useEffect(() => {
    if (channel === "customer" && !targetId) return;
    if (permission === "granted") void enablePush(channel, targetId);
  }, [permission, channel, targetId]);

  async function requestPushPermission() {
    if (typeof Notification === "undefined") return;
    const res = await Notification.requestPermission();
    setPermission(res);
  }

  function markAllRead() {
    setUnreadCount(0);
  }

  return { permission, requestPushPermission, notifications, unreadCount, markAllRead };
}
