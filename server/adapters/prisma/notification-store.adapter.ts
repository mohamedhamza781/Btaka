import { prisma } from "./client.ts";
import {
  PRIVATE_CHANNELS,
  type NotificationChannel,
  type NotificationStore,
  type RealtimeNotificationEvent,
} from "../../modules/support/realtime-hub.ts";

const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

/** Keeps the notification bell across restarts (AC 21.5). */
export class PrismaNotificationStore implements NotificationStore {
  async add(event: RealtimeNotificationEvent): Promise<void> {
    await prisma.notification.create({
      data: { ...event, createdAt: new Date(event.createdAt) },
    });
    // Old rows are swept now and then instead of on a schedule.
    if (Math.random() < 0.02) {
      await prisma.notification.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - KEEP_MS) } } });
    }
  }

  async list(channel: NotificationChannel, targetId?: string | null): Promise<RealtimeNotificationEvent[]> {
    const isPrivate = PRIVATE_CHANNELS.has(channel);
    if (isPrivate && !targetId) return [];
    const rows = await prisma.notification.findMany({
      where: {
        channel,
        ...(isPrivate
          ? { targetId }
          : targetId
            ? { OR: [{ targetId: null }, { targetId }] }
            : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return rows.map((row) => ({
      ...row,
      channel: row.channel as NotificationChannel,
      orderId: row.orderId ?? undefined,
      trackingNumber: row.trackingNumber ?? undefined,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}
