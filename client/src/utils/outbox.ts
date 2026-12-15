/**
 * Orders confirmed without a working connection wait on the device and are
 * sent when it returns (Story 18). Storage is injected so the logic is testable.
 */
export interface QueuedOrder {
  requestId: string;
  kind: "b2c" | "b2b";
  url: string;
  body: Record<string, unknown>;
  summary: string;
  queuedAt: string;
  /** Set when the server refused it for good; it is not retried. */
  error?: string;
}

type Store = Pick<Storage, "getItem" | "setItem">;

export function createOutbox(store: Store, key = "batka_outbox") {
  const read = (): QueuedOrder[] => {
    try {
      const parsed = JSON.parse(store.getItem(key) ?? "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };
  const write = (items: QueuedOrder[]): boolean => {
    try {
      store.setItem(key, JSON.stringify(items));
      return true;
    } catch {
      return false; // storage full or unavailable
    }
  };
  return {
    list: read,
    /** False when it could not be kept on the device. */
    add(item: QueuedOrder): boolean {
      return write([...read().filter((i) => i.requestId !== item.requestId), item]);
    },
    remove(requestId: string): void {
      write(read().filter((i) => i.requestId !== requestId));
    },
    markRejected(requestId: string, error: string): void {
      write(read().map((i) => (i.requestId === requestId ? { ...i, error } : i)));
    },
  };
}

export type SendResult =
  | { state: "sent"; data: Record<string, unknown> }
  | { state: "retry" }
  | { state: "rejected"; messageAr: string };

const SEND_TIMEOUT_MS = 25_000;

/**
 * Sends one order. Only network faults and "busy" answers are retried; an
 * answer that says the order is invalid is final.
 */
export async function sendOrder(
  item: Pick<QueuedOrder, "url" | "body" | "requestId">,
  doFetch: typeof fetch = fetch,
): Promise<SendResult> {
  let res: Response;
  try {
    res = await doFetch(item.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...item.body, requestId: item.requestId }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
  } catch {
    return { state: "retry" };
  }
  let data: Record<string, unknown> = {};
  try {
    data = await res.json();
  } catch {
    // not JSON: a gateway page, treated like a fault below
  }
  if (res.ok && data.ok) return { state: "sent", data };
  if (res.status >= 500 || res.status === 429 || res.status === 409 || res.status === 408) return { state: "retry" };
  return { state: "rejected", messageAr: String(data.messageAr ?? "رفض الخادم الطلب، تحقق من البيانات") };
}
