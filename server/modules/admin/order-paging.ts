/**
 * The dashboard list holds every unfinished order (they need action) and only
 * the newest finished ones; older finished orders load a page at a time.
 */
export const FINISHED_STATUSES = ["DELIVERED", "CANCELLED"] as const;
export const FINISHED_PAGE_SIZE = 50;

export function isFinished(status: string): boolean {
  return (FINISHED_STATUSES as readonly string[]).includes(status);
}

/** `orders` must already be newest first. `after` is the id of the last finished order shown. */
export function pageFinished<T extends { orderId: string; status: string }>(
  orders: readonly T[],
  after?: string,
  size = FINISHED_PAGE_SIZE,
) {
  const finished = orders.filter((o) => isFinished(o.status));
  const start = after ? finished.findIndex((o) => o.orderId === after) + 1 : 0;
  const page = after && start === 0 ? [] : finished.slice(start, start + size);
  const hasMore = start + page.length < finished.length && page.length > 0;
  return { page, nextCursor: hasMore ? page[page.length - 1].orderId : null };
}
