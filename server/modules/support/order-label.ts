import { prisma } from "../../adapters/prisma/client.ts";
import { b2bOrders, b2cOrders, couriers } from "../../shared/store.ts";

/** The number people know an order by. An internal id must never reach an Arabic notice. */
export async function orderLabel(orderId: string): Promise<string> {
  try {
    if (process.env.DATABASE_URL) {
      const row = await prisma.order.findUnique({ where: { id: orderId }, select: { trackingNumber: true } });
      if (row?.trackingNumber) return row.trackingNumber;
    }
    const memory = b2cOrders.find((o) => o.orderId === orderId) ?? b2bOrders.find((o) => o.orderId === orderId);
    if (memory?.trackingNumber) return memory.trackingNumber;
  } catch {
    // Fall through to the generic wording below.
  }
  return "";
}

/** "(BTK-…)" with a leading space, or nothing when the number is unknown. */
export async function orderRef(orderId: string): Promise<string> {
  const label = await orderLabel(orderId);
  return label ? ` (${label})` : "";
}

/** The courier's name, never the internal account id. */
export async function courierLabel(courierId: string): Promise<string> {
  try {
    if (process.env.DATABASE_URL) {
      const row = await prisma.courier.findUnique({ where: { id: courierId }, select: { name: true } });
      if (row?.name) return row.name;
    }
    const memory = couriers.find((c) => c.courierId === courierId);
    if (memory?.name) return memory.name;
  } catch {
    // Fall through to the generic wording below.
  }
  return "مندوب";
}
