/**
 * One order per client request id (Story 18). A key is claimed before the order
 * is created, so a retry or a double press returns the first order instead of
 * creating another.
 */
export type OrderClaim = { state: "new" } | { state: "done"; orderId: string } | { state: "pending" };

export interface OrderRequestStore {
  claim(key: string): Promise<OrderClaim>;
  finish(key: string, orderId: string): Promise<void>;
  release(key: string): Promise<void>;
}

export class MemoryOrderRequestStore implements OrderRequestStore {
  private readonly keys = new Map<string, string>();

  async claim(key: string): Promise<OrderClaim> {
    const existing = this.keys.get(key);
    if (existing === undefined) {
      this.keys.set(key, "pending");
      return { state: "new" };
    }
    return existing === "pending" ? { state: "pending" } : { state: "done", orderId: existing };
  }

  async finish(key: string, orderId: string): Promise<void> {
    this.keys.set(key, orderId);
  }

  async release(key: string): Promise<void> {
    this.keys.delete(key);
  }
}
