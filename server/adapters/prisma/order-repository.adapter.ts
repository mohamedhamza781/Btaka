import { commissionRatio } from "../../modules/finance/commission.ts";
import { vehicleLabelAr } from "../../shared/vehicle-label.ts";
import { ADDRESS_CHANGE_STATUSES } from "../../modules/orders/address-change.ts";
import type { Prisma } from "@prisma/client";
import type { OrderRepository } from "../../modules/orders/ports.ts";
import type { Address, B2COrder } from "../../shared/types.ts";
import { presentImage } from "../cloudflare/media.ts";
import { openRefundIfDue } from "./refunds.ts";
import { releaseDiscountUse } from "./discount-release.ts";
import { prisma, type Tx } from "./client.ts";

/**
 * PostgreSQL / Prisma adapter implementing the OrderRepository Hexagonal Port.
 */
async function courierShareOfFullFee(tx: Tx, fullFee: number): Promise<number> {
  const config = await tx.operationsConfig.findUnique({ where: { id: "singleton" } });
  return Math.round(fullFee * (commissionRatio(config?.driverCommissionPct)) * 100) / 100;
}

const ADDRESS_CHANGE_NOTE = "Order address changed by customer";

export class PrismaOrderRepository implements OrderRepository {
  async save(order: B2COrder): Promise<void> {
    await prisma.$transaction(async (tx: Tx) => {
      await tx.order.upsert({
        where: { id: order.orderId },
        update: {
          status: order.status,
          feeAmount: order.quote.feeAmount,
        },
        create: {
          id: order.orderId,
          trackingNumber: order.trackingNumber,
          isB2B: false,
          customerId: order.customerId,
          isGuest: order.isGuest,
          senderName: order.sender.name,
          senderPhone: order.sender.phone,
          senderAddress: order.sender.address as unknown as Prisma.InputJsonValue,
          recipientName: order.recipient.name,
          recipientPhone: order.recipient.phone,
          recipientAddress: order.recipient.address as unknown as Prisma.InputJsonValue,
          parcelBrief: order.parcelBrief,
          serviceType: order.serviceType,
          scheduleType: order.scheduleType,
          scheduledAt: order.scheduledAt,
          feeAmount: order.quote.feeAmount,
          ...(order.quote.discountCode
            ? {
                discountCode: order.quote.discountCode,
                discountAmount: order.quote.discountAmount ?? 0,
                // The courier is paid on the full price; the discount is the platform's cost.
                driverFee: await courierShareOfFullFee(tx, (order.quote.originalFee ?? order.quote.feeAmount)),
              }
            : {}),
          feePayer: "CUSTOMER",
          currency: order.quote.currency,
          status: order.status,
          timeline: {
            create: order.timeline.map((ev) => ({
              status: ev.status,
              note: ev.note,
              occurredAt: ev.occurredAt,
            })),
          },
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

  async findByTrackingNumber(trackingNumber: string): Promise<B2COrder | null> {
    const row = await prisma.order.findUnique({
      where: { trackingNumber },
      include: {
        courier: true,
        payment: true,
        timeline: { orderBy: { occurredAt: "asc" } },
      },
    });
    if (!row || row.isB2B) return null;

    return {
      orderId: row.id,
      trackingNumber: row.trackingNumber,
      customerId: row.customerId,
      isGuest: row.isGuest,
      sender: {
        name: row.senderName,
        phone: row.senderPhone,
        address: row.senderAddress as unknown as Address,
      },
      recipient: {
        name: row.recipientName,
        phone: row.recipientPhone,
        address: row.recipientAddress as unknown as Address,
      },
      parcelBrief: row.parcelBrief,
      serviceType: row.serviceType,
      scheduleType: row.scheduleType,
      scheduledAt: row.scheduledAt,
      quote: {
        quoteId: `qt_${row.id}`,
        distanceKm: 0,
        feeAmount: row.feeAmount,
        currency: "ILS",
        serviceType: row.serviceType,
        calculatedAt: row.createdAt,
        ...(row.discountCode
          ? {
              discountCode: row.discountCode,
              discountAmount: row.discountAmount,
              originalFee: Math.round((row.feeAmount + row.discountAmount) * 100) / 100,
            }
          : {}),
      },
      status: row.status,
      assignedCourierName: row.courier?.name ?? null,
      assignedCourierPhone: row.courier?.phone ?? null,
      assignedCourierAvatar: presentImage(row.courier?.avatarUrl ?? null),
      assignedCourierVehicle: row.courier ? vehicleLabelAr(row.courier.vehicleType) : null,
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
      timeline: row.timeline.map((t) => ({
        status: t.status,
        occurredAt: t.occurredAt,
        note: t.note ?? undefined,
      })),
      createdAt: row.createdAt,
    };
  }

  async listRecent(
    limit = 5,
    filter?: { customerId?: string; phone?: string },
  ): Promise<B2COrder[]> {
    const orFilters: Prisma.OrderWhereInput[] = [];
    if (filter?.customerId) orFilters.push({ customerId: filter.customerId });
    if (filter?.phone) orFilters.push({ senderPhone: filter.phone });

    const rows = await prisma.order.findMany({
      where: {
        isB2B: false,
        ...(orFilters.length > 0 ? { OR: orFilters } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      include: {
        courier: true,
        payment: true,
        timeline: { orderBy: { occurredAt: "asc" } },
      },
    });
    return rows.map((row) => ({
      orderId: row.id,
      trackingNumber: row.trackingNumber,
      customerId: row.customerId,
      isGuest: row.isGuest,
      sender: {
        name: row.senderName,
        phone: row.senderPhone,
        address: row.senderAddress as unknown as Address,
      },
      recipient: {
        name: row.recipientName,
        phone: row.recipientPhone,
        address: row.recipientAddress as unknown as Address,
      },
      parcelBrief: row.parcelBrief,
      serviceType: row.serviceType,
      scheduleType: row.scheduleType,
      scheduledAt: row.scheduledAt,
      quote: {
        quoteId: `qt_${row.id}`,
        distanceKm: 0,
        feeAmount: row.feeAmount,
        currency: "ILS",
        serviceType: row.serviceType,
        calculatedAt: row.createdAt,
        ...(row.discountCode
          ? {
              discountCode: row.discountCode,
              discountAmount: row.discountAmount,
              originalFee: Math.round((row.feeAmount + row.discountAmount) * 100) / 100,
            }
          : {}),
      },
      status: row.status,
      assignedCourierName: row.courier?.name ?? null,
      assignedCourierPhone: row.courier?.phone ?? null,
      assignedCourierAvatar: presentImage(row.courier?.avatarUrl ?? null),
      assignedCourierVehicle: row.courier ? vehicleLabelAr(row.courier.vehicleType) : null,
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
      timeline: row.timeline.map((t) => ({
        status: t.status,
        occurredAt: t.occurredAt,
        note: t.note ?? undefined,
      })),
      opsStatus: row.opsStatus,
      opsNote: row.opsNote,
      courierAccept: row.courierAccept,
      failureReason: row.failureReason,
      cancelRequest: row.cancelRequest,
      sortingStage: row.sortingStage ?? null,
      createdAt: row.createdAt,
    }));
  }

  /** The refund of an order as its owner sees it, or null when no refund was opened. */
  async refundFor(orderId: string) {
    const refund = await prisma.refundRequest.findFirst({
      where: { orderId, status: { not: "REJECTED" } },
      orderBy: { createdAt: "desc" },
      include: { order: { select: { payment: { select: { amount: true } } } } },
    });
    if (!refund) return null;
    const paid = Number(refund.order.payment?.amount ?? 0);
    const amount = refund.amount === null ? null : Number(refund.amount);
    return {
      refundId: refund.id,
      status: refund.status,
      paid,
      amount,
      kept: amount === null ? null : Math.round((paid - amount) * 100) / 100,
      payoutTo: refund.payoutTo,
      transferredAt: refund.transferredAt,
      transferReceiptUrl: presentImage(refund.transferReceiptUrl),
    };
  }

  /** The customer says where to send the refund; it can change until the money has been sent. */
  async setRefundAccount(orderId: string, account: string): Promise<boolean> {
    const { count } = await prisma.refundRequest.updateMany({
      where: { orderId, status: { not: "REJECTED" }, transferredAt: null },
      data: { payoutTo: account },
    });
    return count > 0;
  }

  async getApprovalMeta(orderId: string) {
    const row = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        opsStatus: true,
        opsNote: true,
        courierAccept: true,
        failureReason: true,
        cancelRequest: true,
        sortingStage: true,
        courier: { select: { phone: true } },
      },
    });
    return row
      ? {
          opsStatus: row.opsStatus,
          opsNote: row.opsNote,
          courierAccept: row.courierAccept,
          failureReason: row.failureReason,
          cancelRequest: row.cancelRequest,
          sortingStage: row.sortingStage ?? null,
          courierPhone: row.courier?.phone ?? null,
        }
      : {
          opsStatus: "PENDING",
          opsNote: null,
          courierAccept: "NONE",
          failureReason: null,
          cancelRequest: null,
          sortingStage: null,
          courierPhone: null,
        };
  }

  /** One conditional write: an approval that lands first keeps the old address. */
  async changeAddresses(orderId: string, addresses: { sender: object; recipient: object }): Promise<boolean> {
    return prisma.$transaction(async (tx: Tx) => {
      const { count } = await tx.order.updateMany({
        where: {
          id: orderId,
          isB2B: false,
          opsStatus: "PENDING",
          status: { in: [...ADDRESS_CHANGE_STATUSES] },
        },
        data: { senderAddress: addresses.sender, recipientAddress: addresses.recipient },
      });
      if (count === 0) return false;
      const order = await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true } });
      await tx.orderTimelineEvent.create({
        data: { orderId, status: order.status, note: ADDRESS_CHANGE_NOTE },
      });
      return true;
    });
  }

  async cancelByCustomer(orderId: string) {
    const cancelled = await prisma.$transaction(async (tx: Tx) => {
      // One conditional write: an approval that lands first keeps the order.
      const { count } = await tx.order.updateMany({
        where: {
          id: orderId,
          isB2B: false,
          opsStatus: "PENDING",
          status: { in: ["CREATED", "AWAITING_COURIER_ASSIGNMENT"] },
        },
        data: { status: "CANCELLED" },
      });
      if (count === 0) return false;
      await tx.orderTimelineEvent.create({
        data: { orderId, status: "CANCELLED", note: "تم إلغاء الطلب من قِبل العميل" },
      });
      await openRefundIfDue(tx, orderId);
      await releaseDiscountUse(tx, orderId);
      return true;
    });
    if (cancelled) return { found: true as const, mode: "APPLIED_DIRECTLY" as const };

    const row = await prisma.order.findUnique({ where: { id: orderId } });
    if (!row || row.isB2B) return { found: false as const };
    // Too late to cancel directly: store one request for staff (AC 14.9).
    const { count } = await prisma.order.updateMany({
      // Once the courier accepted ("on the way") the customer cancels by phone through support.
      where: {
        id: orderId,
        cancelRequest: null,
        courierAccept: { not: "ACCEPTED" },
        status: { in: ["CREATED", "AWAITING_COURIER_ASSIGNMENT", "COURIER_ASSIGNED"] },
      },
      data: { cancelRequest: "PENDING" },
    });
    return {
      found: true as const,
      mode: count === 1 ? ("CANCEL_REQUESTED" as const) : ("NOT_CANCELLABLE" as const),
    };
  }
}
