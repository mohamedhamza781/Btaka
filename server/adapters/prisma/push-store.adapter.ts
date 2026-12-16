import { prisma } from "./client.ts";
import type { PushStore, PushSubscriptionRecord } from "../../modules/push/push.ts";
import type { NotificationChannel } from "../../modules/support/realtime-hub.ts";

export class PrismaPushStore implements PushStore {
  async save(record: PushSubscriptionRecord): Promise<void> {
    // A device that signs in to another account moves with it.
    await prisma.pushSubscription.upsert({
      where: { endpoint: record.endpoint },
      update: record,
      create: record,
    });
  }

  async remove(endpoint: string): Promise<void> {
    await prisma.pushSubscription.deleteMany({ where: { endpoint } });
  }

  async removeAccount(channel: NotificationChannel, targetId: string): Promise<void> {
    await prisma.pushSubscription.deleteMany({ where: { channel, targetId } });
  }

  async find(channel: NotificationChannel, targetId: string | null): Promise<PushSubscriptionRecord[]> {
    const rows = await prisma.pushSubscription.findMany({
      where: { channel, ...(targetId === null ? {} : { targetId }) },
    });
    return rows.map((r) => ({
      endpoint: r.endpoint,
      p256dh: r.p256dh,
      auth: r.auth,
      channel: r.channel as NotificationChannel,
      targetId: r.targetId,
    }));
  }
}
