import type { OrderClaim, OrderRequestStore } from "../../shared/request-dedupe.ts";
import { prisma } from "./client.ts";

const STALE_MS = 2 * 60_000; // a claim that never finished (crash) is reusable after this
const PREFIX = "req:";

export class PrismaOrderRequestStore implements OrderRequestStore {
  async claim(key: string): Promise<OrderClaim> {
    const id = PREFIX + key;
    try {
      await prisma.idempotencyKey.create({ data: { key: id, orderId: "pending" } });
      return { state: "new" };
    } catch (error) {
      if ((error as { code?: string }).code !== "P2002") throw error;
    }
    const row = await prisma.idempotencyKey.findUnique({ where: { key: id } });
    if (!row) return this.claim(key);
    if (row.orderId !== "pending") return { state: "done", orderId: row.orderId };
    if (Date.now() - row.processedAt.getTime() < STALE_MS) return { state: "pending" };
    await prisma.idempotencyKey.deleteMany({ where: { key: id, orderId: "pending" } });
    return this.claim(key);
  }

  async finish(key: string, orderId: string): Promise<void> {
    await prisma.idempotencyKey.update({ where: { key: PREFIX + key }, data: { orderId } });
  }

  async release(key: string): Promise<void> {
    await prisma.idempotencyKey.deleteMany({ where: { key: PREFIX + key } });
  }
}
