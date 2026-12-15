import type { Request } from "express";
import { prisma } from "../../adapters/prisma/client.ts";
import { b2bOrders, b2cOrders } from "../../shared/store.ts";
import { publishRefresh } from "./realtime-hub.ts";

/** Order ids a request touched: the path, the body, or a batch of courier updates. */
function touchedOrders(req: Request): string[] {
  const ids = new Set<string>();
  const add = (v: unknown) => typeof v === "string" && v && ids.add(v);
  add(req.params?.orderId);
  add(req.body?.orderId);
  if (Array.isArray(req.body?.mutations)) for (const m of req.body.mutations.slice(0, 50)) add(m?.orderId);
  return [...ids];
}

async function accountsOf(orderIds: string[]): Promise<{ customers: Set<string>; merchants: Set<string> }> {
  const customers = new Set<string>();
  const merchants = new Set<string>();
  if (orderIds.length === 0) return { customers, merchants };
  if (process.env.DATABASE_URL) {
    const rows = await prisma.order.findMany({
      where: { id: { in: orderIds } },
      select: { customerId: true, merchantId: true },
    });
    for (const r of rows) {
      if (r.customerId) customers.add(r.customerId);
      if (r.merchantId) merchants.add(r.merchantId);
    }
  } else {
    for (const o of b2cOrders) if (orderIds.includes(o.orderId) && o.customerId) customers.add(o.customerId);
    for (const o of b2bOrders) if (orderIds.includes(o.orderId)) merchants.add(o.merchantId);
  }
  return { customers, merchants };
}

/**
 * After a successful change, tells the dashboards to reload (Story 19):
 * staff and couriers always, the customer and merchant only for their own orders.
 */
export async function announceChange(req: Request): Promise<void> {
  for (const channel of ["ops", "admin", "courier"] as const) publishRefresh(channel);
  try {
    const { customers, merchants } = await accountsOf(touchedOrders(req));
    for (const id of customers) publishRefresh("customer", id);
    for (const id of merchants) publishRefresh("merchant", id);
    const reply = /^\/api\/admin\/merchant-messages\/([A-Za-z0-9_-]+)\/reply$/.exec(req.originalUrl.split("?")[0]);
    if (reply) publishRefresh("merchant", reply[1]);
  } catch {
    // Staff were already told; a missed targeted refresh is caught by the slow reload.
  }
}
