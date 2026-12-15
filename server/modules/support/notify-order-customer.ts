import { prisma } from "../../adapters/prisma/client.ts";
import { b2cOrders } from "../../shared/store.ts";
import { publishNotification, type RealtimeNotificationEvent } from "./realtime-hub.ts";

/** Sends a customer notification to the owner of the order only. */
export async function notifyOrderCustomer(
  event: Omit<RealtimeNotificationEvent, "id" | "createdAt" | "channel" | "targetId"> & {
    orderId: string;
  },
): Promise<void> {
  try {
    const order = process.env.DATABASE_URL
      ? await prisma.order.findUnique({
          where: { id: event.orderId },
          select: { customerId: true, merchantId: true },
        })
      : (b2cOrders.find((o) => o.orderId === event.orderId) ?? null);
    if (order?.customerId) {
      publishNotification({ ...event, channel: "customer", targetId: order.customerId });
    }
    const merchantId = order && "merchantId" in order ? order.merchantId : null;
    if (merchantId) {
      publishNotification({ ...event, channel: "merchant", targetId: merchantId });
    }
  } catch (error) {
    // A lost notification must not fail the action that already happened.
    process.stderr.write(
      JSON.stringify({
        level: "warn",
        event: "batka.notify.customer_failed",
        message: (error as Error).message,
      }) + "\n",
    );
  }
}
