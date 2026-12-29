import type { Prisma } from "@prisma/client";
import type {
  B2BOrderRepository,
  MerchantAgreementPort,
} from "../../modules/merchants/ports.ts";
import type { B2BOrder, MerchantAgreement } from "../../modules/merchants/types.ts";
import type { Address } from "../../shared/types.ts";
import { presentImage } from "../cloudflare/media.ts";
import { prisma, type Tx } from "./client.ts";

/**
 * PostgreSQL / Prisma adapter implementing MerchantAgreementPort & B2BOrderRepository.
 */
export class PrismaMerchantRepository
  implements MerchantAgreementPort, B2BOrderRepository
{
  /** The store's own contact and payout details. */
  async profile(merchantId: string) {
    const m = await prisma.merchant.findUnique({ where: { id: merchantId } });
    return m
      ? { phone: m.phone ?? "", bankName: m.bankName ?? "", bankAccountNumber: m.bankAccountNumber ?? "", walletNumber: m.walletNumber ?? "", addressArea: m.addressArea ?? "", addressDetails: m.addressDetails ?? "" }
      : null;
  }

  async updateProfile(
    merchantId: string,
    patch: { phone?: string; bankName?: string; bankAccountNumber?: string; walletNumber?: string; addressArea?: string; addressDetails?: string },
  ) {
    const { count } = await prisma.merchant.updateMany({
      where: { id: merchantId },
      data: Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)),
    });
    return count === 0 ? null : this.profile(merchantId);
  }

  async findActiveByMerchantId(
    merchantId: string,
  ): Promise<MerchantAgreement | null> {
    const merchant = await prisma.merchant.findUnique({
      where: { id: merchantId },
      include: { agreement: true },
    });
    if (!merchant || !merchant.isActive || !merchant.agreement?.isActive) {
      return null;
    }
    return {
      merchantId: merchant.id,
      merchantName: merchant.name,
      baseFee: merchant.agreement.baseFee,
      perKmRate: merchant.agreement.perKmRate,
      expressMultiplier: merchant.agreement.expressMultiplier,
      feePayer: merchant.agreement.feePayer,
      settlementMode: "DELIVERY_ONLY",
      isActive: merchant.agreement.isActive,
    };
  }

  async save(order: B2BOrder): Promise<void> {
    await this.saveAll([order]);
  }

  /** One transaction, so a batch is never half stored. */
  async saveAll(orders: B2BOrder[]): Promise<void> {
    await prisma.$transaction(async (tx: Tx) => {
      for (const order of orders) await tx.order.upsert({
        where: { id: order.orderId },
        // Status is left alone: dispatch may have changed it since this order was read.
        update: {
          readinessStatus: order.readinessStatus,
          readyConfirmedAt: order.readyConfirmedAt,
        },
        create: {
          id: order.orderId,
          trackingNumber: order.trackingNumber,
          isB2B: true,
          merchantId: order.merchantId,
          isGuest: false,
          senderName: order.sender?.name ?? order.customer.name,
          senderPhone: order.sender?.phone ?? order.customer.phone,
          senderAddress: order.pickupAddress as unknown as Prisma.InputJsonValue,
          recipientName: order.recipient.name,
          recipientPhone: order.recipient.phone,
          recipientAddress: order.recipient.address as unknown as Prisma.InputJsonValue,
          parcelBrief: order.parcelBrief,
          serviceType: order.serviceType,
          scheduleType: "IMMEDIATE",
          readinessStatus: order.readinessStatus,
          expectedReadyAt: order.expectedReadyAt,
          readyConfirmedAt: order.readyConfirmedAt,
          feeAmount: order.feeAmount,
          parcelValue: order.parcelValue ?? 0,
          feePayer: order.feePayer,
          currency: order.currency,
          status: order.status,
          batchId: order.batchId ?? null,
          ...(order.receipt
            ? {
                payment: {
                  create: {
                    transactionId: order.receipt.transactionId,
                    amount: order.receipt.amount,
                    currency: order.receipt.currency,
                    method: order.receipt.method,
                    receiptUrl: order.receipt.receiptUrl ?? null,
                    paidAt: order.receipt.paidAt,
                  },
                },
              }
            : {}),
        },
      });
    });
  }

  /** Stores the transfer notice for an existing order and puts it back in the review queue. */
  async attachPaymentNotice(orderId: string, receipt: NonNullable<B2BOrder["receipt"]>): Promise<void> {
    await prisma.paymentTransaction.upsert({
      where: { orderId },
      update: {
        method: receipt.method,
        amount: receipt.amount,
        receiptUrl: receipt.receiptUrl ?? null,
        paidAt: receipt.paidAt,
        status: "PENDING_REVIEW",
        reviewedAt: null,
        reviewedBy: null,
        reviewNote: null,
      },
      create: {
        orderId,
        transactionId: receipt.transactionId,
        amount: receipt.amount,
        currency: receipt.currency,
        method: receipt.method,
        receiptUrl: receipt.receiptUrl ?? null,
        paidAt: receipt.paidAt,
      },
    });
  }

  /**
   * The store asks Operations to cancel an order no courier has accepted yet. One conditional write:
   * a courier accepting first keeps the order.
   */
  async requestCancel(orderId: string, merchantId: string, reason: string): Promise<"REQUESTED" | "NOT_ALLOWED"> {
    return prisma.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({
        where: {
          id: orderId,
          merchantId,
          isB2B: true,
          cancelRequest: null,
          opsStatus: { not: "REJECTED" },
          courierAccept: { not: "ACCEPTED" },
          status: { in: ["CREATED", "AWAITING_COURIER_ASSIGNMENT", "COURIER_ASSIGNED"] },
        },
        data: { cancelRequest: "PENDING" },
      });
      if (count === 0) return "NOT_ALLOWED" as const;
      const row = await tx.order.findUnique({ where: { id: orderId }, select: { status: true } });
      await tx.orderTimelineEvent.create({
        data: {
          orderId,
          status: row?.status ?? "CREATED",
          note: `طلب المتجر إلغاء الطلب، بانتظار قرار العمليات${reason ? `: ${reason}` : ""}`,
        },
      });
      return "REQUESTED" as const;
    });
  }

  async findById(orderId: string): Promise<B2BOrder | null> {
    const row = await prisma.order.findUnique({
      where: { id: orderId },
      include: { courier: true, payment: true },
    });
    if (!row || !row.isB2B || !row.merchantId) return null;

    return {
      orderId: row.id,
      trackingNumber: row.trackingNumber,
      merchantId: row.merchantId,
      customer: { name: row.recipientName, phone: row.recipientPhone },
      sender: { name: row.senderName, phone: row.senderPhone },
      recipient: {
        name: row.recipientName,
        phone: row.recipientPhone,
        address: row.recipientAddress as unknown as Address,
      },
      pickupAddress: row.senderAddress as unknown as Address,
      parcelBrief: row.parcelBrief,
      serviceType: row.serviceType,
      readinessStatus: row.readinessStatus ?? "READY_FOR_PICKUP",
      expectedReadyAt: row.expectedReadyAt,
      readyConfirmedAt: row.readyConfirmedAt,
      feeAmount: row.feeAmount,
      parcelValue: row.parcelValue,
      returnStage: row.returnStage ?? null,
      returnNote: row.returnNote ?? null,
      feePayer: row.feePayer,
      currency: "ILS",
      status: row.status,
      opsStatus: row.opsStatus,
      courierAccept: row.courierAccept,
      cancelRequest: row.cancelRequest ?? null,
      batchId: row.batchId,
      assignedCourier: row.courier
        ? { name: row.courier.name, phone: row.courier.phone }
        : null,
      returnCharge: row.returnCharge ?? null,
      receipt: row.payment
        ? {
            transactionId: row.payment.transactionId,
            amount: row.payment.amount,
            currency: "ILS",
            method: row.payment.method,
            receiptUrl: presentImage(row.payment.receiptUrl),
            paidAt: row.payment.paidAt,
            status: row.payment.status,
          }
        : null,
      createdAt: row.createdAt,
    };
  }

  /** Photos are left out of lists (AC 17.4); `hasAttachment` says one can be loaded. */
  async listMessages(merchantId: string) {
    const [rows, withPhoto] = await Promise.all([
      prisma.merchantMessage.findMany({
        where: { merchantId },
        orderBy: { createdAt: "asc" },
        take: 200,
        select: { id: true, sender: true, text: true, createdAt: true },
      }),
      prisma.merchantMessage.findMany({ where: { merchantId, attachment: { not: null } }, select: { id: true } }),
    ]);
    const photos = new Set(withPhoto.map((m) => m.id));
    return rows.map((m) => ({
      id: m.id,
      sender: m.sender === "ADMIN" ? ("ADMIN" as const) : ("MERCHANT" as const),
      text: m.text,
      at: m.createdAt,
      hasAttachment: photos.has(m.id),
    }));
  }

  async addMessage(
    merchantId: string,
    text: string,
    attachment: string | null = null,
    sender: "MERCHANT" | "ADMIN" = "MERCHANT",
  ) {
    const m = await prisma.merchantMessage.create({ data: { merchantId, text, attachment, sender } });
    return { id: m.id, sender, text: m.text, at: m.createdAt, hasAttachment: attachment !== null };
  }

  /** One photo; a merchant may only read its own. */
  async getMessageAttachment(messageId: string, merchantId?: string): Promise<string | null> {
    const m = await prisma.merchantMessage.findFirst({
      where: { id: messageId, ...(merchantId ? { merchantId } : {}) },
      select: { attachment: true },
    });
    return presentImage(m?.attachment ?? null);
  }

  /** Every merchant that has written, newest conversation first. */
  async listThreads() {
    const rows = await prisma.merchantMessage.findMany({
      orderBy: { createdAt: "desc" },
      take: 400,
      select: { id: true, merchantId: true, sender: true, text: true, createdAt: true, merchant: { select: { name: true } } },
    });
    const withPhoto = new Set(
      (await prisma.merchantMessage.findMany({ where: { attachment: { not: null } }, select: { id: true } })).map((m) => m.id),
    );
    const threads = new Map<string, { merchantId: string; merchantName: string; messages: unknown[] }>();
    for (const m of rows) {
      const thread = threads.get(m.merchantId) ?? { merchantId: m.merchantId, merchantName: m.merchant.name, messages: [] };
      thread.messages.unshift({
        id: m.id,
        sender: m.sender === "ADMIN" ? "ADMIN" : "MERCHANT",
        text: m.text,
        at: m.createdAt,
        hasAttachment: withPhoto.has(m.id),
      });
      threads.set(m.merchantId, thread);
    }
    return [...threads.values()];
  }

  async listByMerchant(merchantId: string): Promise<B2BOrder[]> {
    const rows = await prisma.order.findMany({
      where: { isB2B: true, merchantId },
      orderBy: { createdAt: "desc" },
      include: { courier: true, payment: true },
    });
    return rows.map((row) => ({
      orderId: row.id,
      trackingNumber: row.trackingNumber,
      merchantId: row.merchantId ?? merchantId,
      customer: { name: row.recipientName, phone: row.recipientPhone },
      sender: { name: row.senderName, phone: row.senderPhone },
      recipient: {
        name: row.recipientName,
        phone: row.recipientPhone,
        address: row.recipientAddress as unknown as Address,
      },
      pickupAddress: row.senderAddress as unknown as Address,
      parcelBrief: row.parcelBrief,
      serviceType: row.serviceType,
      readinessStatus: row.readinessStatus ?? "READY_FOR_PICKUP",
      expectedReadyAt: row.expectedReadyAt,
      readyConfirmedAt: row.readyConfirmedAt,
      feeAmount: row.feeAmount,
      parcelValue: row.parcelValue,
      returnStage: row.returnStage ?? null,
      returnNote: row.returnNote ?? null,
      feePayer: row.feePayer,
      currency: "ILS",
      status: row.status,
      sortingStage: row.sortingStage ?? null,
      opsStatus: row.opsStatus,
      opsNote: row.opsNote,
      courierAccept: row.courierAccept,
      cancelRequest: row.cancelRequest ?? null,
      failureReason: row.failureReason ?? null,
      assignedCourier: row.courier
        ? { name: row.courier.name, phone: row.courier.phone }
        : null,
      returnCharge: row.returnCharge ?? null,
      receipt: row.payment
        ? {
            transactionId: row.payment.transactionId,
            amount: row.payment.amount,
            currency: "ILS",
            method: row.payment.method,
            receiptUrl: presentImage(row.payment.receiptUrl),
            paidAt: row.payment.paidAt,
            status: row.payment.status,
          }
        : null,
      etaMinutes: row.etaMinutes,
      etaSetAt: row.etaSetAt,
      createdAt: row.createdAt,
    }));
  }
}
