import { useCallback, useEffect, useRef, useState } from "react";
import { createOutbox, sendOrder, type QueuedOrder } from "../utils/outbox.ts";

const outbox = createOutbox(window.localStorage);

/**
 * Orders waiting on this device. They are sent when the connection returns,
 * when the app is shown again, and every 20 seconds while any is waiting.
 */
export function useOutbox(kind: QueuedOrder["kind"], onSent: (item: QueuedOrder, data: Record<string, unknown>) => void) {
  const [items, setItems] = useState<QueuedOrder[]>(() => outbox.list().filter((i) => i.kind === kind));
  const busy = useRef(false);
  const onSentRef = useRef(onSent);
  onSentRef.current = onSent;

  const refresh = useCallback(() => setItems(outbox.list().filter((i) => i.kind === kind)), [kind]);

  const flush = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      for (const item of outbox.list().filter((i) => i.kind === kind && !i.error)) {
        const result = await sendOrder(item);
        if (result.state === "retry") break;
        if (result.state === "sent") {
          outbox.remove(item.requestId);
          onSentRef.current(item, result.data);
        } else {
          outbox.markRejected(item.requestId, result.messageAr);
        }
        refresh();
      }
    } finally {
      busy.current = false;
      refresh();
    }
  }, [kind, refresh]);

  const hasWaiting = items.some((i) => !i.error);
  useEffect(() => {
    void flush();
    const onOnline = () => void flush();
    const onVisible = () => document.visibilityState === "visible" && void flush();
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    const timer = hasWaiting ? window.setInterval(() => void flush(), 20_000) : undefined;
    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
      if (timer) window.clearInterval(timer);
    };
  }, [flush, hasWaiting]);

  return {
    items,
    flush,
    /** Keeps an order on the device; false when the device could not store it. */
    enqueue(item: QueuedOrder): boolean {
      const stored = outbox.add(item);
      refresh();
      return stored;
    },
    discard(requestId: string) {
      outbox.remove(requestId);
      refresh();
    },
  };
}
