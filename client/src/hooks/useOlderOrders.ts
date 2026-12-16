import { useMemo, useState } from "react";

/**
 * The overview carries every unfinished order and the newest finished ones.
 * This keeps the older pages a person asked for across live reloads (AC 21.4).
 */
export function useOlderOrders<T extends { orderId: string }>(
  recent: T[] | undefined,
  firstCursor: string | null | undefined,
) {
  const [older, setOlder] = useState<T[]>([]);
  const [deeperCursor, setDeeperCursor] = useState<string | null | undefined>(undefined);
  const [loading, setLoading] = useState(false);

  const orders = useMemo(() => {
    const seen = new Set((recent ?? []).map((o) => o.orderId));
    return [...(recent ?? []), ...older.filter((o) => !seen.has(o.orderId))];
  }, [recent, older]);

  const cursor = deeperCursor === undefined ? firstCursor : deeperCursor;

  async function loadMore() {
    if (!cursor || loading) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/orders?after=${encodeURIComponent(cursor)}`);
      const data = await res.json();
      if (data.ok) {
        setOlder((current) => [...current, ...(data.orders as T[])]);
        setDeeperCursor(data.olderOrdersCursor ?? null);
      }
    } catch {
      // The button stays; the person can press it again.
    } finally {
      setLoading(false);
    }
  }

  return { orders, hasMore: Boolean(cursor), loading, loadMore };
}
