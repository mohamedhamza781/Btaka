import type { Prisma } from "@prisma/client";
import type {
  B2BOrderRepository,
  MerchantAgreementPort,
} from "../../modules/merchants/ports.ts";
import type { B2BOrder, MerchantAgreement } from "../../modules/merchants/types.ts";
import type { Address } from "../../shared/types.ts";
import { presentReceiptUrl } from "../cloudflare/images.ts";
import { prisma } from "./client.ts";

/**
 * PostgreSQL / Prisma adapter implementing MerchantAgreementPort & B2BOrderRepository.
 */
export class PrismaMerchantRepository
  implements MerchantAgreementPort, B2BOrderRepository
{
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
      isActive: merchant.agreement.isActive,
    };
  }

  async save(order: B2BOrder): Promise<void> {
    await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.order.upsert({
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
          senderName: order.customer.name,
          senderPhone: order.customer.phone,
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
          feePayer: order.feePayer,
          currency: order.currency,
          status: order.status,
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
      customer: { name: row.senderName, phone: row.senderPhone },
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
      feePayer: row.feePayer,
      currency: "ILS",
      status: row.status,
      assignedCourier: row.courier
        ? { name: row.courier.name, phone: row.courier.phone }
        : null,
      receipt: row.payment
        ? {
            transactionId: row.payment.transactionId,
            amount: row.payment.amount,
            currency: "ILS",
            method: row.payment.method,
            receiptUrl: presentReceiptUrl(row.payment.receiptUrl),
            paidAt: row.payment.paidAt,
            status: row.payment.status,
          }
        : null,
      createdAt: row.createdAt,
    };
  }

  async listMessages(merchantId: string) {
    const rows = await prisma.merchantMessage.findMany({
      where: { merchantId },
      orderBy: { createdAt: "asc" },
      take: 200,
    });
    return rows.map((m) => ({ id: m.id, sender: "MERCHANT" as const, text: m.text, at: m.createdAt }));
  }

  async addMessage(merchantId: string, text: string) {
    const m = await prisma.merchantMessage.create({ data: { merchantId, text } });
    return { id: m.id, sender: "MERCHANT" as const, text: m.text, at: m.createdAt };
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
      customer: { name: row.senderName, phone: row.senderPhone },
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
      feePayer: row.feePayer,
      currency: "ILS",
      status: row.status,
      assignedCourier: row.courier
        ? { name: row.courier.name, phone: row.courier.phone }
        : null,
      receipt: row.payment
        ? {
            transactionId: row.payment.transactionId,
            amount: row.payment.amount,
            currency: "ILS",
            method: row.payment.method,
            receiptUrl: presentReceiptUrl(row.payment.receiptUrl),
            paidAt: row.payment.paidAt,
            status: row.payment.status,
          }
        : null,
      createdAt: row.createdAt,
    }));
  }
}
