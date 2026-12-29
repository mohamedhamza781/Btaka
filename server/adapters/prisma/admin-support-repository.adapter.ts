import { commissionRatio } from "../../modules/finance/commission.ts";
import { vehicleLabelAr } from "../../shared/vehicle-label.ts";
import { randomUUID } from "node:crypto";
import { legFeeTotals, pickupLegSnapshot, savePickupLegs } from "./leg-fees.ts";
import { periodRange } from "../../modules/dispatch/performance.ts";
import { PrismaLedger } from "./ledger.adapter.ts";
import { FINISHED_PAGE_SIZE, FINISHED_STATUSES } from "../../modules/admin/order-paging.ts";
import { balanceDue, driverDue, netEarnings } from "../../modules/finance/ledger.ts";
import { merchantSettlementOwed, summarizeOrders } from "../../modules/admin/order-totals.ts";
import { groupOrders } from "./order-groups.ts";
import type { Prisma } from "@prisma/client";
import type {
  AuditLogEntry,
  AuditLogPort,
} from "../../modules/iam/rbac-audit.ts";
import type {
  Complaint,
  ComplaintRepository,
} from "../../modules/support/complaints-and-notify.ts";
import { ALLOWED_FROM, canAct, canSetStage, type StaffStage } from "../../modules/orders/state-guards.ts";
import { paymentBlocksDispatch, type PaymentDecision } from "../../modules/payments/review.ts";
import { resolveZoneFee } from "../../modules/pricing/zone-fee.ts";
import { presentImage } from "../cloudflare/media.ts";
import { dispatchBlocker } from "../../modules/orders/dispatch-rules.ts";
import { openRefundIfDue } from "./refunds.ts";
import { releaseDiscountUse } from "./discount-release.ts";
import { prisma, type Tx } from "./client.ts";

/**
 * Append-only PostgreSQL / Prisma adapter for AuditLogPort & ComplaintRepository.
 * Update and delete operations on AuditLog are intentionally omitted.
 */
export class PrismaAdminSupportRepository
  implements AuditLogPort, ComplaintRepository
{
  async append(entry: AuditLogEntry): Promise<void> {
    await prisma.auditLog.create({
      data: {
        id: entry.entryId,
        actorId: entry.actorId,
        actionType: entry.actionType,
        targetEntityId: entry.targetEntityId,
        beforeState: (entry.beforeState ?? undefined) as
          | Prisma.InputJsonValue
          | undefined,
        afterState: entry.afterState as Prisma.InputJsonValue,
        occurredAt: entry.occurredAt,
      },
    });
  }

  async listAll(): Promise<readonly AuditLogEntry[]> {
    const rows = await prisma.auditLog.findMany({
      orderBy: { occurredAt: "desc" },
    });
    return rows.map((r) => ({
      entryId: r.id,
      actorId: r.actorId,
      actionType: r.actionType,
      targetEntityId: r.targetEntityId,
      beforeState: (r.beforeState as Record<string, unknown> | null) ?? null,
      afterState: r.afterState as Record<string, unknown>,
      occurredAt: r.occurredAt,
    }));
  }

  async save(complaint: Complaint): Promise<void> {
    await prisma.$transaction(async (tx: Tx) => {
      await tx.customer.upsert({
        where: { id: complaint.customerId },
        update: {},
        create: {
          id: complaint.customerId,
          phone: `guest_${complaint.customerId}`,
          name: "عميل بتكه",
        },
      });

      await tx.complaint.upsert({
        where: { id: complaint.complaintId },
        update: { status: complaint.status },
        create: {
          id: complaint.complaintId,
          customerId: complaint.customerId,
          orderId: complaint.orderId,
          message: complaint.message,
          status: complaint.status,
          createdAt: complaint.createdAt,
        },
      });

      if (complaint.replies.length > 0) {
        await tx.complaintReply.createMany({
          data: complaint.replies.map((rep) => ({
            id: rep.replyId,
            complaintId: complaint.complaintId,
            authorRole: rep.authorRole,
            message: rep.message,
            createdAt: rep.createdAt,
          })),
          skipDuplicates: true,
        });
      }
    });
  }

  async findById(complaintId: string): Promise<Complaint | null> {
    const row = await prisma.complaint.findUnique({
      where: { id: complaintId },
      include: { replies: { orderBy: { createdAt: "asc" } } },
    });
    if (!row) return null;
    return {
      complaintId: row.id,
      customerId: row.customerId,
      orderId: row.orderId,
      message: row.message,
      status: row.status,
      replies: row.replies.map((rep) => ({
        replyId: rep.id,
        authorRole: rep.authorRole === "ADMIN" ? "ADMIN" : "CUSTOMER",
        message: rep.message,
        createdAt: rep.createdAt,
      })),
      createdAt: row.createdAt,
    };
  }

  async listComplaints() {
    const rows = await prisma.complaint.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        replies: { orderBy: { createdAt: "asc" } },
        customer: { select: { name: true, phone: true } },
        order: { select: { trackingNumber: true } },
      },
    });
    return rows.map((row) => ({
      complaintId: row.id,
      customerId: row.customerId,
      customerName: row.customer?.name ?? "عميل بتكه",
      customerPhone: row.customer?.phone ?? null,
      orderId: row.orderId,
      trackingNumber: row.order?.trackingNumber ?? null,
      message: row.message,
      status: row.status,
      replies: row.replies.map((rep) => ({
        replyId: rep.id,
        authorRole: rep.authorRole === "ADMIN" ? "ADMIN" : "CUSTOMER",
        message: rep.message,
        createdAt: rep.createdAt,
      })),
      createdAt: row.createdAt,
    }));
  }

  async getOperationsConfig() {
    // Read first: a write on every request would serialize all traffic on one row.
    const existing = await prisma.operationsConfig.findUnique({ where: { id: "singleton" } });
    if (existing) return existing;
    return prisma.operationsConfig.upsert({
      where: { id: "singleton" },
      update: {},
      create: { id: "singleton" },
    });
  }

  async updateIntake(
    acceptingOrders: boolean,
    pauseMessageAr?: string,
    blackout?: {
      blackoutEnabled?: boolean;
      blackoutStart?: string;
      blackoutEnd?: string;
    },
  ) {
    const patch = {
      acceptingOrders,
      ...(typeof pauseMessageAr === "string" ? { pauseMessageAr } : {}),
      ...(typeof blackout?.blackoutEnabled === "boolean"
        ? { blackoutEnabled: blackout.blackoutEnabled }
        : {}),
      ...(typeof blackout?.blackoutStart === "string"
        ? { blackoutStart: blackout.blackoutStart }
        : {}),
      ...(typeof blackout?.blackoutEnd === "string"
        ? { blackoutEnd: blackout.blackoutEnd }
        : {}),
    };
    return prisma.operationsConfig.upsert({
      where: { id: "singleton" },
      update: patch,
      create: {
        id: "singleton",
        ...patch,
      },
    });
  }

  async updatePricing(
    baseFee: number,
    perKmRate: number,
    driverCommissionPct?: number | null,
  ) {
    return prisma.operationsConfig.upsert({
      where: { id: "singleton" },
      update: { baseFee, perKmRate, ...(driverCommissionPct !== undefined ? { driverCommissionPct } : {}) },
      create: { id: "singleton", baseFee, perKmRate, driverCommissionPct: driverCommissionPct ?? null },
    });
  }

  async updatePaymentSettings(input: {
    paymentBeneficiary: string;
    bankName: string;
    bankAccountNumber: string;
    walletName: string;
    walletNumber: string;
    supportPhone: string;
    paymentNoteAr: string;
    bankTransferEnabled: boolean;
    eWalletEnabled: boolean;
    paymentQr: string;
  }) {
    return prisma.operationsConfig.upsert({
      where: { id: "singleton" },
      update: input,
      create: { id: "singleton", ...input },
    });
  }

  async getReceiptImage(orderId: string): Promise<string | null> {
    const payment = await prisma.paymentTransaction.findUnique({
      where: { orderId },
      select: { receiptUrl: true },
    });
    return presentImage(payment?.receiptUrl ?? null);
  }

  async getDeliveryProof(orderId: string): Promise<string | null> {
    const order = await prisma.order.findUnique({ where: { id: orderId }, select: { deliveryProofUrl: true } });
    return presentImage(order?.deliveryProofUrl ?? null);
  }

  /** The courier and the parcel a deduction is charged against. */
  async orderForDeduction(orderId: string) {
    return prisma.order.findUnique({
      where: { id: orderId },
      select: { courierId: true, trackingNumber: true, parcelBrief: true },
    });
  }

  /** A store order is approved only once Operations have set its delivery fee. */
  async needsDeliveryFee(orderId: string): Promise<boolean> {
    const row = await prisma.order.findUnique({ where: { id: orderId }, select: { isB2B: true, feeAmount: true } });
    return Boolean(row?.isB2B && row.feeAmount <= 0);
  }

  /** Sets the delivery fee of an open store order; returns what the store should be told, or null. */
  async setDeliveryFee(orderId: string, feeAmount: number) {
    const { count } = await prisma.order.updateMany({
      where: {
        id: orderId,
        isB2B: true,
        status: { notIn: ["DELIVERED", "CANCELLED", "DELIVERY_FAILED"] },
      },
      data: { feeAmount },
    });
    if (count === 0) return null;
    const row = await prisma.order.findUnique({
      where: { id: orderId },
      select: { merchantId: true, trackingNumber: true },
    });
    return { merchantId: row?.merchantId ?? null, trackingNumber: row?.trackingNumber ?? orderId };
  }

  async hasUnconfirmedPayment(orderId: string): Promise<boolean> {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { payment: true },
    });
    return paymentBlocksDispatch(order?.payment);
  }

  /** Decides a pending transfer once; a rejected transfer cancels the order. */
  async reviewPayment(input: {
    orderId: string;
    decision: PaymentDecision;
    reviewerId: string;
    note?: string;
  }): Promise<boolean> {
    return prisma.$transaction(async (tx: Tx) => {
      // One transfer may cover several parcels: the decision applies to all of them.
      const reviewed = await tx.order.findUnique({ where: { id: input.orderId } });
      const orderIds = reviewed?.batchId
        ? (await tx.order.findMany({ where: { batchId: reviewed.batchId }, select: { id: true } })).map((o) => o.id)
        : [input.orderId];
      const pending = reviewed?.batchId
        ? (
            await tx.paymentTransaction.findMany({
              where: { orderId: { in: orderIds }, status: "PENDING_REVIEW" },
              select: { orderId: true },
            })
          ).map((p) => p.orderId)
        : orderIds;
      const { count } = await tx.paymentTransaction.updateMany({
        where: { orderId: { in: pending }, status: "PENDING_REVIEW" },
        data: {
          status: input.decision,
          reviewedAt: new Date(),
          reviewedBy: input.reviewerId,
          reviewNote: input.note ?? null,
        },
      });
      if (count === 0) return false;
      for (const orderId of pending) {
      if (input.decision === "REJECTED") {
        const message = input.note || "لم يتم تأكيد إشعار التحويل";
        // Only an order Operations have not approved is cancelled: a store notice rejected later
        // must not cancel a parcel that is already approved or with a courier.
        const { count: cancelled } = await tx.order.updateMany({
          where: { id: orderId, opsStatus: "PENDING", status: { in: ALLOWED_FROM.opsReject } },
          data: {
            status: "CANCELLED",
            opsStatus: "REJECTED",
            opsNote: message,
            failureReason: message,
          },
        });
        if (cancelled > 0) await releaseDiscountUse(tx, orderId);
      }
      const order = await tx.order.findUnique({ where: { id: orderId } });
      await tx.orderTimelineEvent.create({
        data: {
          orderId,
          status: order?.status ?? "CANCELLED",
          note:
            input.decision === "CONFIRMED"
              ? "تم تأكيد استلام الدفع"
              : `تم رفض إشعار الدفع${input.note ? `: ${input.note}` : ""}`,
        },
      });
      // The order may have been cancelled while the transfer waited for review.
      // A confirmed charge for a returned parcel is income, not a payment to give back.
      if (input.decision === "CONFIRMED" && order?.returnCharge == null) await openRefundIfDue(tx, orderId);
      }
      return true;
    });
  }

  /** The reason a courier cannot take this order, or null. */
  async assignmentBlocker(orderId: string, courierId: string): Promise<string | null> {
    const [order, courier] = await Promise.all([
      prisma.order.findUnique({ where: { id: orderId } }),
      prisma.courier.findUnique({ where: { id: courierId } }),
    ]);
    if (!order || !courier) return "الطلب أو السائق غير موجود";
    // A courier only ever sees an order after Operations approved it.
    if (order.opsStatus !== "APPROVED") return "يجب موافقة العمليات على الطلب قبل إسناده لسائق";
    if (!canAct("assign", order.status)) {
      return "لا يمكن تعيين سائق لهذا الطلب في حالته الحالية";
    }
    if (order.courierId === courierId && order.status === "COURIER_ASSIGNED") {
      return "هذا الطلب مسند لهذا السائق مسبقاً";
    }
    return dispatchBlocker(order, courier);
  }

  async listPendingRefunds() {
    const rows = await prisma.refundRequest.findMany({
      where: { status: "PENDING_REVIEW" },
      orderBy: { createdAt: "asc" },
      include: { order: { include: { payment: true } } },
    });
    return rows.map((r) => ({
      refundId: r.id,
      orderId: r.orderId,
      trackingNumber: r.order.trackingNumber,
      amount: r.amount,
      paidAmount: r.order.payment?.amount ?? 0,
      payerName: r.order.senderName,
      payerPhone: r.order.senderPhone,
      note: r.adminNote,
    }));
  }

  /** The order behind a refund, so the customer can be told how finance decided. */
  async refundOrder(refundId: string) {
    const refund = await prisma.refundRequest.findUnique({
      where: { id: refundId },
      include: { order: { include: { payment: true } } },
    });
    if (!refund) return null;
    return {
      orderId: refund.orderId,
      trackingNumber: refund.order.trackingNumber,
      courierId: refund.order.courierId,
      paid: Number(refund.order.payment?.amount ?? 0),
    };
  }

  /** Decides a refund once; an approval needs an amount within what was paid. */
  async decideRefund(refundId: string, status: "APPROVED" | "REJECTED", amount?: number, courierFee?: number): Promise<boolean> {
    const refund = await prisma.refundRequest.findUnique({
      where: { id: refundId },
      include: { order: { include: { payment: true } } },
    });
    if (!refund) return false;
    const value = amount ?? refund.amount ?? undefined;
    if (status === "APPROVED" && !(value && value > 0 && value <= (refund.order.payment?.amount ?? 0))) {
      return false;
    }
    const { count } = await prisma.refundRequest.updateMany({
      where: { id: refundId, status: "PENDING_REVIEW" },
      data: { status, ...(status === "APPROVED" ? { amount: value } : {}) },
    });
    // On approval finance also sets what the courier takes for the return; it replaces the old driver fee.
    if (count === 1 && status === "APPROVED" && courierFee !== undefined && refund.order.courierId) {
      const fee = Math.round(courierFee * 100) / 100;
      await prisma.order.update({
        where: { id: refund.orderId },
        data: { courierReturnFee: fee, courierReturnAt: new Date(), driverFee: fee },
      });
    }
    return count === 1;
  }

  async listCancelRequests() {
    const rows = await prisma.order.findMany({
      where: { cancelRequest: "PENDING", status: { notIn: ["DELIVERED", "CANCELLED"] } },
      orderBy: { createdAt: "asc" },
    });
    return rows.map((o) => ({
      orderId: o.id,
      trackingNumber: o.trackingNumber,
      status: o.status,
      senderName: o.senderName,
      senderPhone: o.senderPhone,
    }));
  }

  /** Returns the courier to inform, or null when there is nothing left to decide. */
  async decideCancelRequest(
    orderId: string,
    decision: "APPROVED" | "REJECTED",
  ): Promise<{ courierId: string | null } | null> {
    return prisma.$transaction(async (tx: Tx) => {
      const approved = decision === "APPROVED";
      const asked = await tx.order.findUnique({ where: { id: orderId }, select: { isB2B: true } });
      const { count } = await tx.order.updateMany({
        where: { id: orderId, cancelRequest: "PENDING", status: { notIn: ["DELIVERED", "CANCELLED"] } },
        data: approved
          ? { cancelRequest: "APPROVED", status: "CANCELLED", failureReason: asked?.isB2B ? "أُلغي بطلب المتجر" : "أُلغي بطلب الزبون" }
          : { cancelRequest: "REJECTED" },
      });
      if (count === 0) return null;
      const order = await tx.order.findUnique({ where: { id: orderId } });
      await tx.orderTimelineEvent.create({
        data: {
          orderId,
          status: order?.status ?? "CANCELLED",
          note: approved ? "تمت الموافقة على طلب الإلغاء" : "تم رفض طلب الإلغاء",
        },
      });
      if (approved) {
        await openRefundIfDue(tx, orderId);
        await releaseDiscountUse(tx, orderId);
      }
      return { courierId: order?.courierId ?? null };
    });
  }

  /** Staff confirm the courier accepted (no connection on the courier's side). Returns the courier, or null if refused. */
  async acceptOnBehalfOfCourier(orderId: string): Promise<{ courierId: string } | null> {
    return prisma.$transaction(async (tx: Tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order?.courierId || order.opsStatus !== "APPROVED") return null;
      const { count } = await tx.order.updateMany({
        where: {
          id: orderId,
          courierId: order.courierId,
          status: { in: ALLOWED_FROM.courierRespond },
          courierAccept: { not: "ACCEPTED" },
          OR: [{ cancelRequest: null }, { cancelRequest: { not: "PENDING" } }],
        },
        data: { courierAccept: "ACCEPTED" },
      });
      if (count === 0) return null;
      await tx.orderTimelineEvent.create({
        data: { orderId, status: "COURIER_ASSIGNED", note: "قبلت العمليات الطلب نيابة عن المندوب" },
      });
      return { courierId: order.courierId };
    });
  }

  /** Records a stage reported to staff. Returns the previous status, or null if refused. */
  async setStage(
    orderId: string,
    stage: StaffStage,
    note: string,
  ): Promise<{ from: string; courierId: string } | null> {
    return prisma.$transaction(async (tx: Tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order?.courierId || !canSetStage(order.status, stage)) return null;
      // Conditional: the courier may have moved the order since it was read.
      const { count } = await tx.order.updateMany({
        where: { id: orderId, status: order.status, courierId: order.courierId },
        data: {
          status: stage,
          courierAccept: "ACCEPTED",
          ...(stage === "DELIVERY_FAILED" ? { failureReason: note } : {}),
        },
      });
      if (count === 0) return null;
      await tx.orderTimelineEvent.create({ data: { orderId, status: stage, note } });
      return { from: order.status, courierId: order.courierId };
    });
  }

  async isAssignable(orderId: string, courierId: string): Promise<boolean> {
    return (await this.assignmentBlocker(orderId, courierId)) === null;
  }

  async assignCourier(
    orderId: string,
    courierId: string,
    driverFee?: number,
    etaMinutes?: number,
  ): Promise<boolean> {
    const courier = await prisma.courier.findUnique({ where: { id: courierId } });
    if (!courier?.isActive || (await this.assignmentBlocker(orderId, courierId))) return false;
    if (await this.hasUnconfirmedPayment(orderId)) return false;
    return prisma.$transaction(async (tx: Tx) => {
      const { count } = await tx.order.updateMany({
        where: {
          id: orderId,
          status: { in: ALLOWED_FROM.assign },
          opsStatus: "APPROVED",
          // Never the same courier twice, even for two requests at once (Story 25).
          // `courierId: null` is listed because `not` skips empty values in SQL.
          OR: [
            { courierId: null },
            { courierId: { not: courier.id } },
            { status: { not: "COURIER_ASSIGNED" } },
          ],
        },
        data: {
          courierId: courier.id,
          status: "COURIER_ASSIGNED",
          opsStatus: "APPROVED",
          courierAccept: "PENDING",
          ...(etaMinutes ? { etaMinutes, etaSetAt: new Date() } : {}),
          ...(typeof driverFee === "number" && Number.isFinite(driverFee) && driverFee >= 0
            ? { driverFee }
            : {}),
        },
      });
      if (count === 0) return false;
      await tx.orderTimelineEvent.create({
        data: {
          orderId,
          status: "COURIER_ASSIGNED",
          note: `تم إسناد الطلب إلى ${courier.name} — بانتظار قبول السائق`,
        },
      });
      return true;
    });
  }

  async broadcastOrder(
    orderId: string,
    driverFee?: number,
    etaMinutes?: number,
  ): Promise<{
    trackingNumber: string;
    fromArea: string;
    toArea: string;
    parcelBrief: string;
    serviceType: string;
    feeAmount: number;
    driverFee: number;
  } | null> {
    if (await this.hasUnconfirmedPayment(orderId)) return null;
    return prisma.$transaction(async (tx: Tx) => {
      const { count } = await tx.order.updateMany({
        where: {
          id: orderId,
          status: { in: ALLOWED_FROM.assign },
          opsStatus: "APPROVED",
          // A parcel the store is still preparing cannot be offered: couriers could not accept it.
          OR: [{ readinessStatus: null }, { readinessStatus: { not: "NEEDS_PREPARATION" } }],
        },
        data: {
          courierId: null,
          status: "AWAITING_COURIER_ASSIGNMENT",
          opsStatus: "APPROVED",
          courierAccept: "NONE",
          ...(etaMinutes ? { etaMinutes, etaSetAt: new Date() } : {}),
          ...(typeof driverFee === "number" && Number.isFinite(driverFee) && driverFee >= 0
            ? { driverFee }
            : {}),
        },
      });
      if (count === 0) return null;
      const updated = await tx.order.findUnique({ where: { id: orderId } });
      if (!updated) return null;
      await tx.orderTimelineEvent.create({
        data: {
          orderId,
          status: "AWAITING_COURIER_ASSIGNMENT",
          note: "أُرسل الطلب لجميع المناديب المتاحين (أول من يقبل يأخذه)",
        },
      });
      const sender = (updated.senderAddress as Record<string, unknown>) ?? {};
      const recipient = (updated.recipientAddress as Record<string, unknown>) ?? {};
      const cfg = await tx.operationsConfig.findUnique({ where: { id: "singleton" } });
      const resolvedDriverFee =
        updated.driverFee ?? Math.round(updated.feeAmount * (commissionRatio(cfg?.driverCommissionPct)) * 100) / 100;
      return {
        trackingNumber: updated.trackingNumber,
        fromArea: String(sender.area ?? "—"),
        toArea: String(recipient.area ?? "—"),
        parcelBrief: updated.parcelBrief,
        serviceType: updated.serviceType,
        feeAmount: updated.feeAmount,
        driverFee: resolvedDriverFee,
      };
    });
  }

  async updateSortingStage(
    orderIds: string[],
    stage: "PICKUP_FOR_SORTING" | "IN_SORTING_CENTER" | "SORTED_FOR_DELIVERY",
    courierId?: string,
    hubName?: string,
    driverFee?: number,
    sortingAddress?: string,
    batchId?: string,
    useCommission?: boolean,
  ): Promise<{ updatedIds: string[]; merchantIds: string[]; courierId: string | null }> {
    return prisma.$transaction(async (tx: Tx) => {
      const orders = await tx.order.findMany({
        where: {
          id: { in: orderIds },
          serviceType: "STANDARD",
          opsStatus: { not: "REJECTED" },
          // PARCEL_PICKED_UP: the courier collected it from the store but has not marked the hand-over yet.
          status: { in: ["CREATED", "AWAITING_COURIER_ASSIGNMENT", "COURIER_ASSIGNED", "PARCEL_PICKED_UP"] },
        },
        select: { id: true, merchantId: true },
      });
      const validIds = orders.map((o) => o.id);
      if (validIds.length === 0) {
        return { updatedIds: [], merchantIds: [], courierId: null };
      }

      // Closing the pickup leg pays the courier who carried the parcel; read it before they are released.
      const pickupLegs = stage === "IN_SORTING_CENTER" ? await pickupLegSnapshot(tx, validIds) : [];
      const trimmedHub = hubName?.trim() || undefined;
      // Without a typed address the point's saved address is used, so Operations writes it only once.
      const savedHub = trimmedHub ? await tx.sortingHub.findUnique({ where: { name: trimmedHub } }) : null;
      const trimmedAddress = sortingAddress?.trim() || savedHub?.address?.trim() || undefined;
      // Naming a point always replaces the earlier address, even when the new point has none yet.
      // One batch id per hand-over, so a courier given several orders answers them together.
      const batchData = { assignBatchId: courierId ? (batchId?.trim() || (validIds.length > 1 ? randomUUID() : null)) : null };
      const addressData = trimmedHub ? { sortingAddress: trimmedAddress ?? "" } : {};
      // Operations may set what the courier earns; without it the order keeps its current fee.
      // A typed fee wins; choosing the commission share clears any earlier fee so the saved percentage applies.
      const feeData =
        courierId && typeof driverFee === "number" && Number.isFinite(driverFee) && driverFee >= 0
          ? { driverFee }
          : courierId && useCommission
            ? { driverFee: null }
            : {};
      if (stage === "PICKUP_FOR_SORTING") {
        await tx.order.updateMany({
          where: { id: { in: validIds } },
          data: {
            sortingStage: "PICKUP_FOR_SORTING",
            ...(trimmedHub ? { sortingHub: trimmedHub } : {}),
            ...addressData,
            opsStatus: "APPROVED",
            // With a courier the parcel follows the normal accept → pickup flow, ending at the sorting centre.
            status: courierId ? "COURIER_ASSIGNED" : "AWAITING_COURIER_ASSIGNMENT",
            // Without a courier any earlier direct assignment is released.
            ...(courierId ? { courierId, courierAccept: "PENDING" as const } : { courierId: null, courierAccept: "NONE" as const }),
            ...batchData,
            ...feeData,
          },
        });
      } else if (stage === "IN_SORTING_CENTER") {
        await tx.order.updateMany({
          where: { id: { in: validIds } },
          data: {
            sortingStage: "IN_SORTING_CENTER",
            ...(trimmedHub ? { sortingHub: trimmedHub } : {}),
            ...addressData,
            opsStatus: "APPROVED",
            status: "AWAITING_COURIER_ASSIGNMENT",
            courierId: null,
            courierAccept: "NONE",
            assignBatchId: null,
          },
        });
      } else if (stage === "SORTED_FOR_DELIVERY" && courierId) {
        await tx.order.updateMany({
          where: { id: { in: validIds } },
          data: {
            sortingStage: "SORTED_FOR_DELIVERY",
            ...(trimmedHub ? { sortingHub: trimmedHub } : {}),
            ...addressData,
            opsStatus: "APPROVED",
            status: "COURIER_ASSIGNED",
            courierId,
            courierAccept: "PENDING",
            ...batchData,
            ...feeData,
          },
        });
      }

      await savePickupLegs(tx, pickupLegs);

      const hubSuffix = trimmedHub ? ` (${trimmedHub})` : "";
      const noteMap = {
        PICKUP_FOR_SORTING: `تم توجيه الطلبات للاستلام من المتجر إلى نقطة الفرز${hubSuffix}`,
        IN_SORTING_CENTER: `وصلت الطلبات إلى نقطة الفرز${hubSuffix} وجاري فرزها حسب المنطقة`,
        SORTED_FOR_DELIVERY: `تم فرز الطلب${hubSuffix} حسب المنطقة وإسناده لمندوب التوصيل`,
      } as const;

      await tx.orderTimelineEvent.createMany({
        data: validIds.map((orderId) => ({
          orderId,
          status: courierId && stage !== "IN_SORTING_CENTER" ? "COURIER_ASSIGNED" : "AWAITING_COURIER_ASSIGNMENT",
          note: noteMap[stage],
        })),
      });

      const merchantIds = Array.from(
        new Set(orders.map((o) => o.merchantId).filter((id): id is string => Boolean(id))),
      );
      return { updatedIds: validIds, merchantIds, courierId: courierId ?? null };
    });
  }

  async listSortingHubs() {
    let hubs = await prisma.sortingHub.findMany({
      where: { isActive: true },
      orderBy: { createdAt: "asc" },
    });
    if (hubs.length === 0) {
      await prisma.sortingHub.createMany({
        data: [
          { name: "غزة", governorate: "GAZA" },
          { name: "خانيونس", governorate: "KHAN_YUNIS" },
          { name: "الوسطى", governorate: "MIDDLE_AREA" },
        ],
        skipDuplicates: true,
      });
      hubs = await prisma.sortingHub.findMany({
        where: { isActive: true },
        orderBy: { createdAt: "asc" },
      });
    }
    return hubs;
  }

  async createSortingHub(
    name: string,
    governorate: "GAZA" | "NORTH_GAZA" | "MIDDLE_AREA" | "KHAN_YUNIS" | "RAFAH",
    address = "",
    phone = "",
    contactName = "",
  ) {
    return prisma.sortingHub.upsert({
      where: { name },
      update: { governorate, address, phone, contactName, isActive: true },
      create: { name, governorate, address, phone, contactName, isActive: true },
    });
  }

  async updateSortingHub(
    hubId: string,
    data: { governorate?: "GAZA" | "NORTH_GAZA" | "MIDDLE_AREA" | "KHAN_YUNIS" | "RAFAH"; address?: string; phone?: string; contactName?: string },
  ) {
    const { count } = await prisma.sortingHub.updateMany({ where: { id: hubId }, data });
    return count === 0 ? null : prisma.sortingHub.findUnique({ where: { id: hubId } });
  }

  async deleteSortingHub(hubId: string) {
    await prisma.sortingHub.deleteMany({ where: { id: hubId } });
  }

  async updateCourierBank(
    courierId: string,
    bankName: string,
    bankAccountNumber: string,
    walletNumber: string,
  ) {
    await prisma.courier.update({
      where: { id: courierId },
      data: { bankName, bankAccountNumber, walletNumber },
    });
  }

  async decideCourierReject(
    orderId: string,
    decision: "APPROVED" | "REJECTED",
    note?: string,
  ): Promise<{ ok: true; courierId: string | null; trackingNumber: string; backTo: "SORTING" | "PICKUP" | null } | { ok: false }> {
    return prisma.$transaction(async (tx: Tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order || order.courierAccept !== "REJECT_PENDING") {
        return { ok: false as const };
      }
      if (decision === "APPROVED") {
        // A sorted order goes back to the sorting section so Operations pick another courier there:
        // a rejected delivery from the sorting point returns to the sorting point, a rejected
        // pickup returns to the list of orders waiting to be sent to sorting.
        const sortingReset =
          order.sortingStage === "SORTED_FOR_DELIVERY"
            ? { sortingStage: "IN_SORTING_CENTER", assignBatchId: null, driverFee: null }
            : order.sortingStage === "PICKUP_FOR_SORTING"
              ? { sortingStage: null, assignBatchId: null, driverFee: null }
              : {};
        await tx.order.update({
          where: { id: orderId },
          data: {
            courierId: null,
            courierAccept: "NONE",
            status: "AWAITING_COURIER_ASSIGNMENT",
            failureReason: null,
            ...sortingReset,
          },
        });
        await tx.orderTimelineEvent.create({
          data: {
            orderId,
            status: "AWAITING_COURIER_ASSIGNMENT",
            note: note?.trim() || "وافقت الإدارة على اعتذار المندوب — بانتظار إعادة الإسناد",
          },
        });
      } else {
        await tx.order.update({
          where: { id: orderId },
          data: {
            courierAccept: "PENDING",
            failureReason: null,
          },
        });
        await tx.orderTimelineEvent.create({
          data: {
            orderId,
            status: order.status,
            note: note?.trim() || "رفضت الإدارة اعتذار المندوب — يرجى متابعة تنفيذ الطلب",
          },
        });
      }
      const backTo =
        decision !== "APPROVED"
          ? null
          : order.sortingStage === "SORTED_FOR_DELIVERY"
            ? ("SORTING" as const)
            : order.sortingStage === "PICKUP_FOR_SORTING"
              ? ("PICKUP" as const)
              : null;
      return { ok: true as const, courierId: order.courierId, trackingNumber: order.trackingNumber, backTo };
    });
  }

  async setOpsDecision(
    orderId: string,
    decision: "APPROVED" | "REJECTED",
    note?: string,
    etaMinutes?: number,
  ): Promise<boolean> {
    const approved = decision === "APPROVED";
    const message = note?.trim() || (approved ? "تمت الموافقة على الطلب من العمليات" : "تم رفض الطلب من العمليات");
    if (approved && (await this.hasUnconfirmedPayment(orderId))) return false;
    return prisma.$transaction(async (tx: Tx) => {
      const { count } = await tx.order.updateMany({
        where: {
          id: orderId,
          status: { in: approved ? ALLOWED_FROM.opsApprove : ALLOWED_FROM.opsReject },
        },
        data: approved
          ? {
              opsStatus: "APPROVED",
              opsNote: message,
              ...(etaMinutes ? { etaMinutes, etaSetAt: new Date() } : {}),
            }
          : { opsStatus: "REJECTED", opsNote: message, status: "CANCELLED", failureReason: message },
      });
      if (count === 0) return false;
      const row = await tx.order.findUnique({ where: { id: orderId } });
      await tx.orderTimelineEvent.create({
        data: { orderId, status: row?.status ?? "CANCELLED", note: message },
      });
      if (!approved) {
        await openRefundIfDue(tx, orderId);
        await releaseDiscountUse(tx, orderId);
      }
      return true;
    });
  }

  async recordRefund(refund: {
    refundId: string;
    orderId: string;
    amount: number;
    method: string;
    status: string;
  }): Promise<void> {
    const orderExists = await prisma.order.findUnique({
      where: { id: refund.orderId },
      select: { id: true },
    });
    if (!orderExists) return;
    await prisma.refundRequest.create({
      data: {
        id: refund.refundId,
        orderId: refund.orderId,
        amount: refund.amount,
        method: refund.method,
        status: refund.status,
      },
    });
  }

  async listActiveAds() {
    const ads = await prisma.adBanner.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
    });
    return ads.map((ad) => ({ ...ad, imageData: presentImage(ad.imageData) as string }));
  }

  async createAd(input: {
    title: string;
    imageData: string;
    linkUrl?: string | null;
    objectPos?: string;
  }) {
    return prisma.adBanner.create({
      data: {
        title: input.title,
        imageData: input.imageData,
        linkUrl: input.linkUrl ?? null,
        objectPos: input.objectPos ?? "center",
      },
    });
  }

  async deleteAd(adId: string) {
    await prisma.adBanner.deleteMany({ where: { id: adId } });
  }

  async orderCourierId(orderId: string): Promise<string | null> {
    const row = await prisma.order.findUnique({ where: { id: orderId }, select: { courierId: true } });
    return row?.courierId ?? null;
  }

  /**
   * Staff cancel an order before pickup after the customer phoned support. `deduction` is the part of the
   * delivery fee that is kept; the rest goes back to the customer as a refund request.
   */
  async staffCancelOrder(orderId: string, deduction: number, note: string) {
    return prisma.$transaction(async (tx: Tx) => {
      const { count } = await tx.order.updateMany({
        where: { id: orderId, status: { in: ALLOWED_FROM.opsReject } },
        data: { status: "CANCELLED", failureReason: note, cancelRequest: "APPROVED" },
      });
      if (count === 0) return null;
      const order = await tx.order.findUnique({ where: { id: orderId } });
      await tx.orderTimelineEvent.create({ data: { orderId, status: "CANCELLED", note } });
      await openRefundIfDue(tx, orderId, deduction);
      await releaseDiscountUse(tx, orderId);
      return {
        courierId: order?.courierId ?? null,
        trackingNumber: order?.trackingNumber ?? orderId,
        paid: Number(order?.feeAmount ?? 0),
      };
    });
  }

  /** All-time results of every courier: ratings over all their deliveries, counts and complaints against them. */
  async courierLifetime() {
    const [ratings, finished, complaints] = await Promise.all([
      prisma.orderRating.findMany({ select: { orderId: true, stars: true, courierStars: true } }),
      prisma.order.groupBy({
        by: ["courierId", "status"],
        where: { courierId: { not: null }, status: { in: ["DELIVERED", "DELIVERY_FAILED"] } },
        _count: { _all: true },
      }),
      prisma.complaint.findMany({
        where: { order: { courierId: { not: null } } },
        select: { order: { select: { courierId: true } } },
      }),
    ]);
    const owners = await prisma.order.findMany({
      where: { id: { in: ratings.map((r) => r.orderId) }, courierId: { not: null } },
      select: { id: true, courierId: true },
    });
    const ownerOf = new Map(owners.map((o) => [o.id, o.courierId as string]));
    const out: Record<string, {
      rating: number | null; ratingCount: number; serviceRating: number | null;
      delivered: number; failed: number; complaints: number;
    }> = {};
    const slot = (id: string) =>
      (out[id] ??= { rating: null, ratingCount: 0, serviceRating: null, delivered: 0, failed: 0, complaints: 0 });
    const sums: Record<string, { c: number; cs: number; s: number; sn: number }> = {};
    for (const r of ratings) {
      const id = ownerOf.get(r.orderId);
      if (!id) continue;
      const t = (sums[id] ??= { c: 0, cs: 0, s: 0, sn: 0 });
      if (r.courierStars) { t.c += 1; t.cs += r.courierStars; }
      if (r.stars) { t.s += r.stars; t.sn += 1; }
    }
    for (const [id, t] of Object.entries(sums)) {
      const row = slot(id);
      row.ratingCount = t.c;
      row.rating = t.c ? Math.round((t.cs / t.c) * 10) / 10 : null;
      row.serviceRating = t.sn ? Math.round((t.s / t.sn) * 10) / 10 : null;
    }
    for (const f of finished) {
      const row = slot(f.courierId as string);
      if (f.status === "DELIVERED") row.delivered += f._count._all;
      else row.failed += f._count._all;
    }
    for (const c of complaints) if (c.order?.courierId) slot(c.order.courierId).complaints += 1;
    return out;
  }

  /** One courier's full file for Operations: ratings with comments and the complaints filed on their orders. */
  async courierProfile(courierId: string) {
    const courier = await prisma.courier.findUnique({ where: { id: courierId } });
    if (!courier) return null;
    const lifetime = (await this.courierLifetime())[courierId] ?? {
      rating: null, ratingCount: 0, serviceRating: null, delivered: 0, failed: 0, complaints: 0,
    };
    const orders = await prisma.order.findMany({ where: { courierId }, select: { id: true, trackingNumber: true } });
    const track = new Map(orders.map((o) => [o.id, o.trackingNumber]));
    const [ratings, complaints] = await Promise.all([
      prisma.orderRating.findMany({
        where: { orderId: { in: [...track.keys()] } },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.complaint.findMany({
        where: { order: { courierId } },
        orderBy: { createdAt: "desc" },
        take: 50,
        include: { order: { select: { trackingNumber: true } }, customer: { select: { name: true, phone: true } } },
      }),
    ]);
    return {
      courier: {
        courierId: courier.id,
        name: courier.name,
        phone: courier.phone,
        zone: courier.zone,
        avatarUrl: presentImage(courier.avatarUrl ?? null),
        vehicleName: vehicleLabelAr(courier.vehicleType),
        isActive: courier.isActive,
      },
      lifetime,
      ratings: ratings.map((r) => ({
        trackingNumber: track.get(r.orderId) ?? "",
        courierStars: r.courierStars,
        serviceStars: r.stars,
        comment: r.comment,
        at: r.createdAt,
      })),
      complaints: complaints.map((c) => ({
        trackingNumber: c.order?.trackingNumber ?? "",
        customer: c.customer?.name || c.customer?.phone || "",
        message: c.message,
        status: c.status,
        at: c.createdAt,
      })),
    };
  }

  /** Tracking number and route text, kept with a redirect record. */
  async orderBrief(orderId: string): Promise<{ trackingNumber: string; route: string } | null> {
    const row = await prisma.order.findUnique({
      where: { id: orderId },
      select: { trackingNumber: true, senderAddress: true, recipientAddress: true },
    });
    if (!row) return null;
    const area = (v: unknown) => String((v as { area?: unknown } | null)?.area ?? "—");
    return { trackingNumber: row.trackingNumber, route: `${area(row.senderAddress)} ← ${area(row.recipientAddress)}` };
  }

  /** Light status of every courier, polled by the dashboards so availability and busy state stay current. */
  async courierLiveStatus() {
    const [couriers, active] = await Promise.all([
      prisma.courier.findMany({ select: { id: true, isActive: true, isAvailable: true } }),
      prisma.order.groupBy({
        by: ["courierId"],
        where: { courierId: { not: null }, status: { in: ["COURIER_ASSIGNED", "PARCEL_PICKED_UP", "OUT_FOR_DELIVERY"] } },
        _count: { _all: true },
      }),
    ]);
    const busy = new Map(active.map((a) => [a.courierId, a._count._all]));
    return couriers.map((c) => ({
      courierId: c.id,
      isActive: c.isActive,
      isAvailable: c.isAvailable,
      activeTaskCount: busy.get(c.id) ?? 0,
    }));
  }

  /** Every registered customer with contact data, saved addresses and order history totals. */
  /** Phones of the active customers among the given ids (one per number); suspended accounts get no campaign. */
  async customerPhones(ids: string[]): Promise<string[]> {
    const rows = await prisma.customer.findMany({
      where: { id: { in: ids }, isActive: true },
      select: { phone: true },
    });
    return Array.from(new Set(rows.map((r) => r.phone).filter((p): p is string => Boolean(p))));
  }

  async listCustomers() {
    const [customers, orderStats, complaintStats] = await Promise.all([
      prisma.customer.findMany({
        orderBy: { createdAt: "desc" },
        include: { addresses: { orderBy: { isDefault: "desc" } } },
      }),
      prisma.order.groupBy({
        by: ["customerId", "status"],
        where: { customerId: { not: null } },
        _count: { _all: true },
        _sum: { feeAmount: true },
        _max: { createdAt: true },
      }),
      prisma.complaint.groupBy({ by: ["customerId"], _count: { _all: true } }),
    ]);
    const complaintsBy = new Map(complaintStats.map((c) => [c.customerId, c._count._all]));
    return customers.map((c) => {
      const mine = orderStats.filter((o) => o.customerId === c.id);
      const total = mine.reduce((n, o) => n + o._count._all, 0);
      const delivered = mine.filter((o) => o.status === "DELIVERED").reduce((n, o) => n + o._count._all, 0);
      const cancelled = mine.filter((o) => o.status === "CANCELLED").reduce((n, o) => n + o._count._all, 0);
      const spent = mine.filter((o) => o.status === "DELIVERED").reduce((n, o) => n + Number(o._sum.feeAmount ?? 0), 0);
      const last = mine.reduce<Date | null>((m, o) => (o._max.createdAt && (!m || o._max.createdAt > m) ? o._max.createdAt : m), null);
      return {
        customerId: c.id,
        name: c.name ?? "",
        phone: c.phone,
        email: c.email ?? "",
        avatarUrl: c.avatarUrl,
        isActive: c.isActive,
        createdAt: c.createdAt,
        addresses: c.addresses.map((a) => ({
          label: a.label, governorate: a.governorate, city: a.city, area: a.area,
          neighborhood: a.neighborhood, details: a.details, isDefault: a.isDefault,
        })),
        orders: { total, delivered, cancelled, spent: Math.round(spent * 100) / 100, lastOrderAt: last },
        complaints: complaintsBy.get(c.id) ?? 0,
      };
    });
  }

  async listStaffUsers() {
    const rows = await prisma.staffUser.findMany({
      orderBy: { createdAt: "asc" },
    });
    return rows.map((s) => ({
      staffId: s.id,
      email: s.email,
      fullName: s.fullName,
      roleName: s.roleName,
      permissions: s.permissions,
      isActive: s.isActive,
      shiftStart: s.shiftStart,
      shiftEnd: s.shiftEnd,
      createdAt: s.createdAt,
    }));
  }

  async findStaffById(staffId: string) {
    const s = await prisma.staffUser.findUnique({ where: { id: staffId } });
    if (!s || !s.isActive) return null;
    return {
      staffId: s.id,
      email: s.email,
      fullName: s.fullName,
      roleName: s.roleName,
      permissions: s.permissions,
      isActive: s.isActive,
      shiftStart: s.shiftStart,
      shiftEnd: s.shiftEnd,
    };
  }

  async upsertStaffUser(input: {
    passwordHash: string;
    email: string;
    fullName?: string;
    roleName: string;
    permissions: string[];
    isActive?: boolean;
    shiftStart?: string;
    shiftEnd?: string;
  }) {
    const s = await prisma.staffUser.upsert({
      where: { email: input.email.trim().toLowerCase() },
      update: {
        ...(input.fullName ? { fullName: input.fullName } : {}),
        passwordHash: input.passwordHash,
        roleName: input.roleName,
        permissions: input.permissions,
        ...(typeof input.isActive === "boolean" ? { isActive: input.isActive } : {}),
        ...(input.shiftStart ? { shiftStart: input.shiftStart } : {}),
        ...(input.shiftEnd ? { shiftEnd: input.shiftEnd } : {}),
      },
      create: {
        email: input.email.trim().toLowerCase(),
        fullName: input.fullName ?? "",
        passwordHash: input.passwordHash,
        roleName: input.roleName,
        permissions: input.permissions,
        isActive: input.isActive ?? true,
        shiftStart: input.shiftStart ?? "08:00",
        shiftEnd: input.shiftEnd ?? "16:00",
      },
    });
    return {
      staffId: s.id,
      email: s.email,
      fullName: s.fullName,
      roleName: s.roleName,
      permissions: s.permissions,
      isActive: s.isActive,
      shiftStart: s.shiftStart,
      shiftEnd: s.shiftEnd,
      createdAt: s.createdAt,
    };
  }

  async updateStaffUser(
    staffId: string,
    input: {
      fullName?: string;
      permissions?: string[];
      isActive?: boolean;
      roleName?: string;
      shiftStart?: string;
      shiftEnd?: string;
    },
  ) {
    const s = await prisma.staffUser.update({
      where: { id: staffId },
      data: {
        ...(input.fullName ? { fullName: input.fullName } : {}),
        ...(input.permissions ? { permissions: input.permissions } : {}),
        ...(typeof input.isActive === "boolean" ? { isActive: input.isActive } : {}),
        ...(input.roleName ? { roleName: input.roleName } : {}),
        ...(input.shiftStart ? { shiftStart: input.shiftStart } : {}),
        ...(input.shiftEnd ? { shiftEnd: input.shiftEnd } : {}),
      },
    });
    return {
      staffId: s.id,
      email: s.email,
      fullName: s.fullName,
      roleName: s.roleName,
      permissions: s.permissions,
      isActive: s.isActive,
      shiftStart: s.shiftStart,
      shiftEnd: s.shiftEnd,
      createdAt: s.createdAt,
    };
  }

  async createCourier(input: {
    passwordHash: string;
    name: string;
    phone: string;
    zone: string;
    vehicleType: "BICYCLE" | "ELECTRIC_BIKE" | "CAR" | "VAN" | "PICKUP_TRUCK";
    maxWeightKg: number;
    shiftStart?: string;
    shiftEnd?: string;
  }) {
    return prisma.courier.create({
      data: {
        name: input.name,
        phone: input.phone,
        passwordHash: input.passwordHash,
        zone: input.zone,
        vehicleType: input.vehicleType,
        maxWeightKg: input.maxWeightKg,
        isActive: true,
        isAvailable: true,
        shiftStart: input.shiftStart ?? "08:00",
        shiftEnd: input.shiftEnd ?? "16:00",
      },
    });
  }

  async toggleCourierActive(courierId: string, isActive: boolean) {
    return prisma.courier.update({
      where: { id: courierId },
      data: { isActive, ...(!isActive ? { isAvailable: false } : {}) },
    });
  }

  async setCourierVehicleName(courierId: string, vehicleName: string) {
    return prisma.courier.update({ where: { id: courierId }, data: { vehicleName: vehicleName || null } });
  }

  /**
   * Per-courier statement for a date range (both days inclusive, Gaza time):
   * earned on parcels delivered in the range, deductions and payouts recorded in it,
   * plus each courier's current unpaid balance across all time.
   */
  async courierReport(fromDay: string, toDay: string) {
    // Gaza calendar days, like the other courier reports; the end is exclusive.
    const inRange = { gte: periodRange("day", fromDay).from, lt: periodRange("day", toDay).to };
    const [config, couriers, delivered, deductions, payouts, paidAll, deductedAll, groups] = await Promise.all([
      this.getOperationsConfig(),
      prisma.courier.findMany({ orderBy: { createdAt: "asc" } }),
      prisma.order.findMany({
        where: {
          status: "DELIVERED",
          courierId: { not: null },
          timeline: { some: { status: "DELIVERED", occurredAt: inRange } },
        },
        select: { courierId: true, feeAmount: true, driverFee: true },
      }),
      prisma.courierDeduction.findMany({ where: { voidedAt: null, createdAt: inRange } }),
      prisma.payout.findMany({ where: { partyType: "COURIER", createdAt: inRange } }),
      new PrismaLedger().paidByParty("COURIER"),
      new PrismaLedger().deductedByCourier(),
      groupOrders(prisma),
    ]);
    const [legsAll, legsInRange] = await Promise.all([legFeeTotals(prisma), legFeeTotals(prisma, { range: inRange })]);
    const ratio = commissionRatio(config?.driverCommissionPct);
    const totals = summarizeOrders(groups, ratio, legsAll);
    const sum = (rows: Array<{ amount: unknown }>) =>
      Math.round(rows.reduce((s, r) => s + Number(r.amount), 0) * 100) / 100;
    return couriers.map((c) => {
      const mine = delivered.filter((o) => o.courierId === c.id);
      const earned =
        Math.round(
          (legsInRange.get(c.id) ?? 0) * 100 +
          mine.reduce(
            (s, o) =>
              s +
              driverDue(
                { feeAmount: Number(o.feeAmount), driverFee: o.driverFee === null ? null : Number(o.driverFee) },
                ratio,
              ),
            0,
          ) * 100,
        ) / 100;
      const deducted = sum(deductions.filter((d) => d.courierId === c.id));
      const paid = sum(payouts.filter((p) => p.partyId === c.id));
      const net = netEarnings(earned, deducted);
      return {
        courierId: c.id,
        name: c.name,
        phone: c.phone,
        vehicleName: vehicleLabelAr(c.vehicleType),
        deliveredCount: mine.length,
        earned,
        deducted,
        net,
        paid,
        unpaid: Math.round((net - paid) * 100) / 100,
        currentBalanceDue: balanceDue(
          netEarnings(totals.couriers.get(c.id)?.earned ?? 0, deductedAll.get(c.id) ?? 0),
          paidAll.get(c.id) ?? 0,
        ),
      };
    });
  }

  async updateCourierShift(courierId: string, shiftStart: string, shiftEnd: string) {
    return prisma.courier.update({
      where: { id: courierId },
      data: { shiftStart, shiftEnd },
    });
  }

  async createMerchant(input: {
    passwordHash: string;
    name: string;
    email: string;
    baseFee: number;
    perKmRate: number;
    feePayer: "MERCHANT" | "CUSTOMER" | "SPLIT";
    /** Self-registered stores wait for dashboard approval. */
    approvalStatus?: "PENDING" | "APPROVED";
    phone?: string;
    bankName?: string;
    bankAccountNumber?: string;
    walletNumber?: string;
  }) {
    return prisma.merchant.create({
      data: {
        phone: input.phone,
        bankName: input.bankName,
        bankAccountNumber: input.bankAccountNumber,
        walletNumber: input.walletNumber,
        approvalStatus: input.approvalStatus ?? "APPROVED",
        name: input.name,
        email: input.email.trim().toLowerCase(),
        passwordHash: input.passwordHash,
        isActive: true,
        agreement: {
          create: {
            baseFee: input.baseFee,
            perKmRate: input.perKmRate,
            expressMultiplier: 1.5,
            feePayer: input.feePayer,
            isActive: true,
          },
        },
      },
      include: { agreement: true },
    });
  }

  async setMerchantSettlementMode(merchantId: string, mode: "DELIVERY_ONLY") {
    const { count } = await prisma.merchantAgreement.updateMany({
      where: { merchantId },
      data: { settlementMode: mode },
    });
    return count > 0;
  }

  /**
   * Documents a parcel's way back to its sender or store. Any order may be picked;
   * the stage only moves forward, and every step lands in the order's timeline.
   */
  async setReturnStage(
    trackingNumber: string,
    stage: "RETURN_STARTED" | "IN_TRANSIT" | "RETURNED",
    note: string,
  ): Promise<
    | { ok: true; orderId: string; merchantId: string | null; customerId: string | null }
    | { ok: false; error: "NotFound" | "Backwards" }
  > {
    const rank = { RETURN_STARTED: 1, IN_TRANSIT: 2, RETURNED: 3 } as const;
    return prisma.$transaction(async (tx: Tx) => {
      const row = await tx.order.findUnique({ where: { trackingNumber } });
      if (!row) return { ok: false, error: "NotFound" } as const;
      const current = row.returnStage ? rank[row.returnStage as keyof typeof rank] ?? 0 : 0;
      if (rank[stage] <= current) return { ok: false, error: "Backwards" } as const;
      const label = {
        RETURN_STARTED: "بدء إرجاع الطرد",
        IN_TRANSIT: "الطرد المرتجع في الطريق للمُرسِل",
        RETURNED: "تم تسليم الطرد المرتجع للمُرسِل / المتجر",
      }[stage];
      await tx.order.update({
        where: { id: row.id },
        data: { returnStage: stage, returnNote: note || null, returnUpdatedAt: new Date() },
      });
      await tx.orderTimelineEvent.create({
        data: { orderId: row.id, status: row.status, note: note ? `${label}: ${note}` : label },
      });
      return { ok: true, orderId: row.id, merchantId: row.merchantId, customerId: row.customerId } as const;
    });
  }

  /** A staff-created order skips Operations approval: the staff member is the approver. */
  async markManualOrder(orderId: string, note: string) {
    await prisma.order.update({
      where: { id: orderId },
      data: { manualCreated: true, opsStatus: "APPROVED", opsNote: note || "أُنشئ بواسطة فريق العمليات" },
    });
  }

  async setMerchantApproval(merchantId: string, approve: boolean) {
    return prisma.merchant.update({
      where: { id: merchantId },
      data: approve
        ? { approvalStatus: "APPROVED", isActive: true }
        : { approvalStatus: "REJECTED", isActive: false },
    });
  }

  async toggleMerchantActive(merchantId: string, isActive: boolean) {
    return prisma.merchant.update({
      where: { id: merchantId },
      data: { isActive },
    });
  }

  async recordFinancialAction(input: {
    actionType: string;
    targetEntityId: string;
    amount: number;
    note: string;
    actorId?: string;
  }) {
    await this.append({
      entryId: `aud_fin_${Date.now()}`,
      actorId: input.actorId || "staff_ops",
      actionType: input.actionType,
      targetEntityId: input.targetEntityId,
      beforeState: null,
      afterState: { amount: input.amount, note: input.note },
      occurredAt: new Date(),
    });
  }

  /** Updates the address note; a failed delivery is retried by the chosen courier. */
  async resolveOrderIssue(
    orderId: string,
    updatedDetails: string,
    retryOrder: boolean,
    courierChoice: "SAME" | "RELEASE" = "SAME",
  ): Promise<boolean> {
    return prisma.$transaction(async (tx: Tx) => {
      const row = await tx.order.findUnique({ where: { id: orderId } });
      if (!row || !canAct("resolveIssue", row.status)) return false;
      const prevAddr = (row.recipientAddress as Record<string, unknown>) ?? {};
      const retry = retryOrder && row.status === "DELIVERY_FAILED";
      const release = retry && (courierChoice === "RELEASE" || !row.courierId);
      const status = !retry ? row.status : release ? "AWAITING_COURIER_ASSIGNMENT" : "PARCEL_PICKED_UP";
      const { count } = await tx.order.updateMany({
        where: { id: orderId, status: row.status },
        data: {
          recipientAddress: { ...prevAddr, details: updatedDetails } as Prisma.InputJsonValue,
          ...(retry ? { status, failureReason: null } : {}),
          ...(release ? { courierId: null, courierAccept: "NONE" } : {}),
        },
      });
      if (count === 0) return false;
      await tx.orderTimelineEvent.create({
        data: {
          orderId,
          status,
          note: release
            ? `إعادة توصيل بسائق آخر (استلام الطرد من السائق السابق أو المكتب): ${updatedDetails}`
            : `تحديث من العمليات: ${updatedDetails}`,
        },
      });
      return true;
    });
  }

  /**
   * Closes a returned parcel. `deduction` is what Operations keep of the delivery fee for the trip; the
   * rest of a confirmed payment goes back to the payer. Without it the refund amount is left to finance.
   */
  async markReturnedToSender(
    orderId: string,
    deduction?: number,
    courierFee?: number,
  ): Promise<false | { trackingNumber: string; paid: number; kept: number; refund: number; courierId: string | null; courierFee: number | null }> {
    return prisma.$transaction(async (tx: Tx) => {
      const row = await tx.order.findUnique({ where: { id: orderId }, include: { payment: true } });
      if (!row) return false;
      const { count } = await tx.order.updateMany({
        where: { id: orderId, status: { in: ALLOWED_FROM.returnToSender } },
        data: {
          status: "CANCELLED",
          failureReason: row.failureReason
            ? `${row.failureReason} — تمت الإعادة للمُرسِل`
            : "تمت الإعادة للمُرسِل",
        },
      });
      if (count === 0) return false;
      const confirmed = row.payment?.status === "CONFIRMED";
      const paid = confirmed ? Number(row.payment?.amount ?? 0) : 0;
      const kept = deduction === undefined ? 0 : Math.min(Math.max(0, deduction), paid);
      // The courier's new price for the return replaces the old driver fee.
      const paidCourierFee = row.courierId && courierFee !== undefined ? Math.round(courierFee * 100) / 100 : null;
      if (paidCourierFee !== null) {
        await tx.order.update({ where: { id: orderId }, data: { courierReturnFee: paidCourierFee, courierReturnAt: new Date(), driverFee: paidCourierFee } });
      }
      const refund = Math.round((paid - kept) * 100) / 100;
      await tx.orderTimelineEvent.create({
        data: {
          orderId,
          status: "CANCELLED",
          note:
            deduction !== undefined && confirmed
              ? `أُعيد الطرد للمُرسِل أو المتجر: خُصم ${kept} ₪ من رسوم التوصيل ويُرجع ${refund} ₪`
              : "أُعيد الطرد للمُرسِل أو المتجر من العمليات",
        },
      });
      await openRefundIfDue(tx, orderId, deduction ?? 0, deduction !== undefined);
      return { trackingNumber: row.trackingNumber, paid, kept, refund, courierId: row.courierId, courierFee: paidCourierFee };
    });
  }

  /**
   * Asks a store that had not paid for a returned parcel to pay for the trip. The store answers with a
   * transfer notice and finance approves it like any other payment.
   */
  async setReturnCharge(orderId: string, amount: number): Promise<false | { merchantId: string | null; trackingNumber: string }> {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { payment: true, refunds: { select: { status: true } } },
    });
    if (!order) return false;
    const returned =
      order.status === "DELIVERY_FAILED" || (order.status === "CANCELLED" && (order.failureReason ?? "").includes("الإعادة"));
    const paidOrPending = order.payment?.status === "CONFIRMED" || order.payment?.status === "PENDING_REVIEW";
    if (!returned || paidOrPending || order.refunds.some((r) => r.status !== "REJECTED")) return false;
    if (order.returnChargeAt && order.payment?.status === "CONFIRMED") return false;
    await prisma.order.update({
      where: { id: orderId },
      data: { returnCharge: Math.round(amount * 100) / 100, returnChargeAt: new Date() },
    });
    return { merchantId: order.merchantId, trackingNumber: order.trackingNumber };
  }

  /** Changes what the courier takes for a returned parcel, at any time after the return. */
  async setCourierReturnFee(orderId: string, fee: number): Promise<false | { trackingNumber: string; courierId: string; before: number | null }> {
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order || !order.courierId) return false;
    const returned =
      order.status === "DELIVERY_FAILED" ||
      (order.status === "CANCELLED" && (order.failureReason ?? "").includes("الإعادة")) ||
      order.courierReturnFee !== null;
    if (!returned) return false;
    const value = Math.round(fee * 100) / 100;
    await prisma.order.update({
      where: { id: orderId },
      data: { courierReturnFee: value, courierReturnAt: order.courierReturnAt ?? new Date(), driverFee: value },
    });
    return { trackingNumber: order.trackingNumber, courierId: order.courierId, before: order.courierReturnFee };
  }

  async listServiceZones() {
    const count = await prisma.serviceZone.count();
    if (count === 0) {
      await prisma.serviceZone.createMany({
        data: [
          { name: "الرمال", governorate: "GAZA" },
          { name: "تل الهوا", governorate: "GAZA" },
          { name: "الشيخ رضوان", governorate: "GAZA" },
          { name: "شمال غزة — جباليا", governorate: "NORTH_GAZA" },
          { name: "الوسطى — دير البلح", governorate: "MIDDLE_AREA" },
          { name: "خانيونس — البلد", governorate: "KHAN_YUNIS" },
          { name: "رفح — وسط البلد", governorate: "RAFAH" },
        ],
        skipDuplicates: true,
      });
    }
    return prisma.serviceZone.findMany({ orderBy: { createdAt: "asc" } });
  }

  async createServiceZone(input: {
    name: string;
    governorate: "NORTH_GAZA" | "GAZA" | "MIDDLE_AREA" | "KHAN_YUNIS" | "RAFAH";
    deliveryFee?: number | null;
  }) {
    return prisma.serviceZone.create({
      data: {
        name: input.name,
        governorate: input.governorate,
        deliveryFee: input.deliveryFee ?? null,
        isActive: true,
      },
    });
  }

  async updateServiceZone(
    zoneId: string,
    patch: { isActive?: boolean; deliveryFee?: number | null },
  ) {
    return prisma.serviceZone.update({ where: { id: zoneId }, data: patch });
  }

  async deleteServiceZone(zoneId: string) {
    await prisma.serviceZone.deleteMany({ where: { id: zoneId } });
  }

  async listZonePricingRules() {
    return prisma.zonePricingRule.findMany({
      where: { isActive: true },
      orderBy: { createdAt: "desc" },
    });
  }

  async upsertZonePricingRule(input: {
    fromZone: string;
    toZone: string;
    fixedFee: number;
    expressFee?: number | null;
    distanceKm?: number | null;
  }) {
    return prisma.zonePricingRule.upsert({
      where: {
        fromZone_toZone: { fromZone: input.fromZone, toZone: input.toZone },
      },
      update: {
        fixedFee: input.fixedFee,
        expressFee: input.expressFee ?? null,
        distanceKm: input.distanceKm ?? null,
        isActive: true,
      },
      create: {
        fromZone: input.fromZone,
        toZone: input.toZone,
        fixedFee: input.fixedFee,
        expressFee: input.expressFee ?? null,
        distanceKm: input.distanceKm ?? null,
        isActive: true,
      },
    });
  }

  async findPairDistanceKm(fromZone: string, toZone: string): Promise<number | null> {
    if (!fromZone || !toZone) return null;
    const rule = await prisma.zonePricingRule.findFirst({
      where: {
        isActive: true,
        OR: [
          { fromZone, toZone },
          { fromZone: toZone, toZone: fromZone },
        ],
      },
    });
    if (!rule || rule.distanceKm == null) return null;
    const km = Number(rule.distanceKm);
    return Number.isFinite(km) && km > 0 ? km : null;
  }

  async updateOrderAddressAndFee(
    orderId: string,
    input: {
      pickupArea?: string;
      pickupDetails?: string;
      deliveryArea?: string;
      deliveryDetails?: string;
      feeOverride?: number | null;
    },
  ) {
    return prisma.$transaction(async (tx: Tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order) return { ok: false as const, error: "NotFound" as const };
      if (["DELIVERED", "RETURNED_TO_SENDER", "CANCELLED"].includes(order.status)) {
        return { ok: false as const, error: "TerminalStatus" as const };
      }

      const prevSender = (order.senderAddress as Record<string, unknown>) ?? {};
      const prevRecipient = (order.recipientAddress as Record<string, unknown>) ?? {};
      const prevFromArea = String(prevSender.area ?? "");
      const prevToArea = String(prevRecipient.area ?? "");
      const newFromArea = input.pickupArea?.trim() || prevFromArea;
      const newToArea = input.deliveryArea?.trim() || prevToArea;

      const [zones, rules] = await Promise.all([
        tx.serviceZone.findMany({ where: { name: { in: [newFromArea, newToArea] } } }),
        tx.zonePricingRule.findMany({
          where: {
            isActive: true,
            OR: [
              { fromZone: newFromArea, toZone: newToArea },
              { fromZone: newToArea, toZone: newFromArea },
            ],
          },
        }),
      ]);

      const normalizedRules = rules.map((r) => ({
        ...r,
        distanceKm: r.distanceKm != null ? Number(r.distanceKm) : null,
      }));
      const zoneFee = resolveZoneFee(
        zones,
        normalizedRules,
        newFromArea,
        newToArea,
        order.serviceType === "EXPRESS" ? "EXPRESS" : "STANDARD",
      );
      const fromZoneRow = zones.find((z) => z.name === newFromArea);
      const toZoneRow = zones.find((z) => z.name === newToArea);

      const newFee =
        typeof input.feeOverride === "number" && input.feeOverride > 0
          ? input.feeOverride
          : zoneFee !== null
            ? zoneFee
            : order.feeAmount;

      const nextSender = {
        ...prevSender,
        area: newFromArea,
        neighborhood: newFromArea,
        ...(fromZoneRow ? { governorate: fromZoneRow.governorate } : {}),
        ...(input.pickupDetails !== undefined ? { details: input.pickupDetails.trim() } : {}),
      };
      const nextRecipient = {
        ...prevRecipient,
        area: newToArea,
        neighborhood: newToArea,
        ...(toZoneRow ? { governorate: toZoneRow.governorate } : {}),
        ...(input.deliveryDetails !== undefined ? { details: input.deliveryDetails.trim() } : {}),
      };

      const matchedRule = normalizedRules.find(
        (r) =>
          (r.fromZone === newFromArea && r.toZone === newToArea) ||
          (r.fromZone === newToArea && r.toZone === newFromArea),
      );
      const nextDistanceKm = matchedRule?.distanceKm && matchedRule.distanceKm > 0 ? matchedRule.distanceKm : 0;

      await tx.order.update({
        where: { id: orderId },
        data: {
          senderAddress: nextSender,
          recipientAddress: nextRecipient,
          feeAmount: newFee,
        },
      });
      await tx.orderTimelineEvent.create({
        data: {
          orderId,
          status: order.status,
          note: `تم تعديل مسار الطلب (${newFromArea} ← ${newToArea}) وتحديث الرسوم إلى ${newFee} ₪`,
        },
      });

      return {
        ok: true as const,
        courierId: order.courierId,
        previous: { fromArea: prevFromArea, toArea: prevToArea, feeAmount: order.feeAmount },
        updated: { fromArea: newFromArea, toArea: newToArea, feeAmount: newFee, distanceKm: nextDistanceKm },
      };
    });
  }

  async deleteZonePricingRule(ruleId: string) {
    await prisma.zonePricingRule.deleteMany({ where: { id: ruleId } });
  }

  async findFixedZoneFee(
    fromZone: string,
    toZone: string,
    serviceType: "STANDARD" | "EXPRESS",
  ): Promise<number | null> {
    if (!fromZone || !toZone) return null;
    const [zones, rules] = await Promise.all([
      prisma.serviceZone.findMany({ where: { name: { in: [fromZone, toZone] } } }),
      prisma.zonePricingRule.findMany({
        where: {
          isActive: true,
          OR: [
            { fromZone, toZone },
            { fromZone: toZone, toZone: fromZone },
          ],
        },
      }),
    ]);
    return resolveZoneFee(
      zones,
      rules.map((r) => ({ ...r, distanceKm: r.distanceKm != null ? Number(r.distanceKm) : null })),
      fromZone,
      toZone,
      serviceType,
    );
  }

  /** Every unfinished order plus one page of finished ones, or an older page. */
  async listDashboardOrders(driverRatio: number, after?: string) {
    const include = {
      courier: true,
      merchant: true,
      // Without the image column: it is loaded per order (AC 15.4).
      payment: {
        select: {
          transactionId: true, amount: true, currency: true,
          method: true, status: true, paidAt: true,
        },
      },
      timeline: { orderBy: { occurredAt: "asc" as const } },
    };
    const finished = { in: [...FINISHED_STATUSES] };
    const [open, older] = await Promise.all([
      after
        ? Promise.resolve([])
        : prisma.order.findMany({
            where: { status: { notIn: [...FINISHED_STATUSES] } },
            orderBy: { createdAt: "desc" },
            include,
          }),
      prisma.order.findMany({
        where: { status: finished },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: FINISHED_PAGE_SIZE + 1,
        ...(after ? { cursor: { id: after }, skip: 1 } : {}),
        include,
      }),
    ]);
    const page = older.slice(0, FINISHED_PAGE_SIZE);
    const rows = [...open, ...page].sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime());
    const withImage = new Set(
      (
        await prisma.paymentTransaction.findMany({
          where: { receiptUrl: { not: null }, orderId: { in: rows.map((r) => r.id) } },
          select: { orderId: true },
        })
      ).map((p) => p.orderId),
    );
    const ratingByOrder = new Map(
      (
        await prisma.orderRating.findMany({ where: { orderId: { in: rows.map((r) => r.id) } } })
      ).map((r) => [r.orderId, { stars: r.stars, courierStars: r.courierStars, comment: r.comment }]),
    );
    const pickupLegByOrder = new Map(
      (await prisma.sortingLegFee.findMany({ where: { orderId: { in: rows.map((r) => r.id) } } })).map((l) => [l.orderId, Number(l.amount)]),
    );
    const batchIds = [...new Set(rows.flatMap((r) => (r.batchId ? [r.batchId] : [])))];
    const batches = new Map(
      (batchIds.length
        ? await prisma.order.groupBy({
            by: ["batchId"],
            where: { batchId: { in: batchIds } },
            _count: { _all: true },
            _sum: { feeAmount: true },
          })
        : []
      ).map((g) => [g.batchId, { size: g._count._all, total: Number(g._sum.feeAmount ?? 0) }]),
    );
    const orders = rows.map((row) => {
      const courierDue = driverDue(row, driverRatio);
      const platformNet = Math.round((row.feeAmount - courierDue) * 100) / 100;
      return {
        orderId: row.id,
        trackingNumber: row.trackingNumber,
        orderType: row.isB2B ? "B2B" : "B2C",
        merchantName: row.merchant?.name ?? null,
        readinessStatus: row.readinessStatus ?? null,
        senderName: row.senderName,
        senderPhone: row.senderPhone,
        senderAddress: row.senderAddress,
        parcelBrief: row.parcelBrief,
        serviceType: row.serviceType,
        status: row.status,
        sortingStage: row.sortingStage ?? null,
        sortingHub: row.sortingHub ?? null,
        opsStatus: row.opsStatus,
        opsNote: row.opsNote,
        courierAccept: row.courierAccept,
        failureReason: row.failureReason ?? null,
        parcelValue: row.parcelValue,
        cancelRequest: row.cancelRequest ?? null,
        returnStage: row.returnStage ?? null,
        returnNote: row.returnNote ?? null,
        returnUpdatedAt: row.returnUpdatedAt ?? null,
        manualCreated: row.manualCreated,
        etaMinutes: row.etaMinutes,
        etaSetAt: row.etaSetAt,
        courierId: row.courierId,
        assignedCourierName: row.courier?.name ?? null,
        assignedCourierPhone: row.courier?.phone ?? null,
        assignedCourierAvatar: presentImage(row.courier?.avatarUrl ?? null),
        assignedCourierVehicle: row.courier ? vehicleLabelAr(row.courier.vehicleType) : null,
        driverFee: row.driverFee ?? null,
        /** What the courier who carried it from the store to the sorting point earned. */
        pickupLegFee: pickupLegByOrder.get(row.id) ?? null,
        courierDue,
        platformNet,
        recipient: {
          name: row.recipientName,
          phone: row.recipientPhone,
          address: row.recipientAddress,
        },
        quote: {
          feeAmount: row.feeAmount,
          currency: row.currency,
        },
        payment: row.payment
          ? {
              transactionId: row.payment.transactionId,
              amount: row.payment.amount,
              currency: row.payment.currency,
              method: row.payment.method,
              receiptUrl: null,
              hasReceipt: withImage.has(row.id),
              batch: row.batchId ? batches.get(row.batchId) : undefined,
              status: row.payment.status,
              paidAt: row.payment.paidAt,
            }
          : null,
        timeline: row.timeline,
        createdAt: row.createdAt,
        rating: ratingByOrder.get(row.id) ?? null,
      };
    });
    return { orders, nextCursor: older.length > FINISHED_PAGE_SIZE ? page[page.length - 1].id : null };
  }

  /**
   * What stores owe, order by order: the delivery fee, the payment notice they sent and its review,
   * and for returned parcels what was kept of the fee and what is refunded.
   */
  async merchantDues(merchantId?: string, party: "ALL" | "B2B" | "B2C" = "ALL") {
    const rows = await prisma.order.findMany({
      where: {
        ...(party === "B2B" ? { isB2B: true } : party === "B2C" ? { isB2B: false } : {}),
        ...(merchantId ? { merchantId } : party === "B2B" ? { merchantId: { not: null } } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 600,
      include: {
        merchant: { select: { name: true, agreement: { select: { settlementMode: true } } } },
        courier: { select: { name: true } },
        payment: { select: { transactionId: true, amount: true, currency: true, method: true, status: true, paidAt: true } },
        refunds: { orderBy: { createdAt: "desc" as const } },
      },
    });
    const withImage = new Set(
      (
        await prisma.paymentTransaction.findMany({
          where: { receiptUrl: { not: null }, orderId: { in: rows.map((r) => r.id) } },
          select: { orderId: true },
        })
      ).map((p) => p.orderId),
    );
    return rows.map((row) => {
      const refund = row.refunds.find((r) => r.status !== "REJECTED") ?? null;
      const paid = row.payment?.status === "CONFIRMED" ? Number(row.payment.amount) : 0;
      return {
        orderId: row.id,
        trackingNumber: row.trackingNumber,
        merchantId: row.merchantId,
        partyType: row.isB2B ? ("B2B" as const) : ("B2C" as const),
        merchantName: row.isB2B ? (row.merchant?.name ?? "—") : row.senderName || "زبون",
        /** Marked as a returned parcel (failed delivery, or already handed back to the sender). */
        returned:
          row.status === "DELIVERY_FAILED" ||
          Boolean(row.returnStage) ||
          (row.status === "CANCELLED" && (row.failureReason ?? "").includes("الإعادة")),
        settlementMode: "DELIVERY_ONLY" as const,
        createdAt: row.createdAt,
        status: row.status,
        opsStatus: row.opsStatus,
        parcelBrief: row.parcelBrief,
        recipientName: row.recipientName,
        feeAmount: Number(row.feeAmount),
        parcelValue: Number(row.parcelValue),
        failureReason: row.failureReason ?? null,
        returnStage: row.returnStage ?? null,
        payment: row.payment
          ? {
              transactionId: row.payment.transactionId,
              amount: Number(row.payment.amount),
              currency: row.payment.currency,
              method: row.payment.method,
              status: row.payment.status,
              paidAt: row.payment.paidAt,
              hasReceipt: withImage.has(row.id),
              receiptUrl: null,
            }
          : null,
        paidConfirmed: paid,
        returnCharge: row.returnCharge === null ? null : Number(row.returnCharge),
        courierName: row.courier?.name ?? null,
        courierReturnFee: row.courierReturnFee === null ? null : Number(row.courierReturnFee),
        refund: refund
          ? {
              refundId: refund.id,
              status: refund.status,
              amount: refund.amount === null ? null : Number(refund.amount),
              note: refund.adminNote,
              payoutTo: refund.payoutTo ?? null,
              transferredAt: refund.transferredAt,
              transferReceiptUrl: presentImage(refund.transferReceiptUrl),
            }
          : null,
      };
    });
  }

  /** Records that finance sent the refund, with the transfer notice; allowed once, after approval and with an account. */
  async markRefundTransferred(refundId: string, receiptUrl: string | null) {
    const refund = await prisma.refundRequest.findUnique({
      where: { id: refundId },
      include: { order: { select: { trackingNumber: true } } },
    });
    if (!refund || refund.status !== "APPROVED" || !refund.payoutTo || refund.transferredAt) return null;
    const { count } = await prisma.refundRequest.updateMany({
      where: { id: refundId, status: "APPROVED", transferredAt: null },
      data: { transferredAt: new Date(), ...(receiptUrl ? { transferReceiptUrl: receiptUrl } : {}) },
    });
    if (count !== 1) return null;
    return {
      orderId: refund.orderId,
      trackingNumber: refund.order.trackingNumber,
      amount: refund.amount === null ? 0 : Number(refund.amount),
    };
  }

  /** Approved refunds: what was kept of the paid fee (the deduction) and what went back, for the finance reports. */
  async approvedRefunds() {
    const rows = await prisma.refundRequest.findMany({
      where: { status: "APPROVED", amount: { not: null } },
      include: { order: { select: { trackingNumber: true, payment: { select: { amount: true } } } } },
      orderBy: { createdAt: "desc" },
      take: 2000,
    });
    return rows.map((r) => {
      const paid = Number(r.order.payment?.amount ?? 0);
      const refunded = Number(r.amount ?? 0);
      return {
        refundId: r.id,
        orderId: r.orderId,
        trackingNumber: r.order.trackingNumber,
        createdAt: r.createdAt,
        paid,
        refunded,
        kept: Math.max(0, Math.round((paid - refunded) * 100) / 100),
      };
    });
  }

  async getOverview() {
    const [
      config,
      groups,
      couriers,
      merchants,
      complaints,
      auditEntries,
      ads,
      staffUsers,
      serviceZones,
      zonePricingRules,
      sortingHubs,
    ] = await Promise.all([
        this.getOperationsConfig(),
        // Totals are counted by the database, not row by row (AC 23.1).
        groupOrders(prisma),
        prisma.courier.findMany({ orderBy: { createdAt: "asc" } }),
        prisma.merchant.findMany({
          orderBy: { createdAt: "asc" },
          include: { agreement: true },
        }),
        this.listComplaints(),
        this.listAll(),
        this.listActiveAds(),
        this.listStaffUsers(),
        this.listServiceZones(),
        this.listZonePricingRules(),
        this.listSortingHubs(),
      ]);

    const defaultDriverRatio = commissionRatio(config.driverCommissionPct);
    const totals = summarizeOrders(groups, defaultDriverRatio, await legFeeTotals(prisma));
    const list = await this.listDashboardOrders(defaultDriverRatio);
    const ledger = new PrismaLedger();
    const returnSettlements = await this.approvedRefunds();
    // Charges stores paid for returned parcels: income for the platform.
    const returnCharges = (
      await prisma.order.findMany({
        where: { returnCharge: { not: null }, payment: { is: { status: "CONFIRMED" } } },
        select: { id: true, trackingNumber: true, returnCharge: true, payment: { select: { reviewedAt: true, paidAt: true } } },
      })
    ).map((o) => ({
      orderId: o.id,
      trackingNumber: o.trackingNumber,
      createdAt: (o.payment?.reviewedAt ?? o.payment?.paidAt ?? new Date()).toISOString(),
      amount: Number(o.returnCharge),
    }));
    const returnCourierFees = (
      await prisma.order.findMany({
        where: { courierReturnFee: { not: null } },
        select: { id: true, trackingNumber: true, courierReturnAt: true, courierReturnFee: true },
      })
    ).map((o) => ({ orderId: o.id, trackingNumber: o.trackingNumber, createdAt: (o.courierReturnAt ?? new Date()).toISOString(), fee: Number(o.courierReturnFee) }));
    // A courier's weekly payout request stays open until a payout is recorded after it.
    const lastPaidAt = new Map(
      (
        await prisma.payout.groupBy({ by: ["partyId"], where: { partyType: "COURIER" }, _max: { createdAt: true } })
      ).map((p) => [p.partyId, p._max.createdAt]),
    );
    const [paidCouriers, paidMerchants, deductedCouriers] = await Promise.all([
      ledger.paidByParty("COURIER"),
      ledger.paidByParty("MERCHANT"),
      ledger.deductedByCourier(),
    ]);

    return {
      acceptingOrders: config.acceptingOrders,
      pauseMessageAr: config.pauseMessageAr,
      blackoutEnabled: config.blackoutEnabled,
      blackoutStart: config.blackoutStart,
      blackoutEnd: config.blackoutEnd,
      driverCommissionPct: config.driverCommissionPct,
      pricingRule: {
        baseFee: config.baseFee,
        perKmRate: config.perKmRate,
        expressMultiplier: config.expressMult,
        minimumFee: config.minFee,
      },
      paymentSettings: {
        paymentBeneficiary: config.paymentBeneficiary,
        bankName: config.bankName,
        bankAccountNumber: config.bankAccountNumber,
        walletName: config.walletName,
        walletNumber: config.walletNumber,
        paymentNoteAr: config.paymentNoteAr,
        paymentQr: presentImage(config.paymentQr) ?? "",
        bankTransferEnabled: config.bankTransferEnabled,
        eWalletEnabled: config.eWalletEnabled,
      },
      b2cCount: totals.b2cCount,
      b2bCount: totals.b2bCount,
      kpis: totals.kpis,
      returnSettlements,
      returnCourierFees,
      returnCharges,
      orders: list.orders,
      olderOrdersCursor: list.nextCursor,
      couriers: couriers.map((c) => ({
        courierId: c.id,
        name: c.name,
        phone: c.phone,
        zone: c.zone,
        vehicleType: c.vehicleType,
        vehicleName: c.vehicleName ?? "",
        avatarUrl: presentImage(c.avatarUrl ?? null),
        maxWeightKg: c.maxWeightKg,
        isActive: c.isActive,
        isAvailable: c.isAvailable,
        shiftStart: c.shiftStart,
        shiftEnd: c.shiftEnd,
        bankName: c.bankName ?? "",
        bankAccountNumber: c.bankAccountNumber ?? "",
        walletNumber: c.walletNumber ?? "",
        payoutRequestedAt:
          c.lastPayoutRequestAt && (!lastPaidAt.get(c.id) || lastPaidAt.get(c.id)! < c.lastPayoutRequestAt)
            ? c.lastPayoutRequestAt.toISOString()
            : null,
        activeTaskCount: totals.couriers.get(c.id)?.active ?? 0,
        deliveredCount: totals.couriers.get(c.id)?.delivered ?? 0,
        earningsBalance: netEarnings(totals.couriers.get(c.id)?.earned ?? 0, deductedCouriers.get(c.id) ?? 0),
        deductedTotal: deductedCouriers.get(c.id) ?? 0,
        // Every order is prepaid, so a courier never holds cash.
        codCustody: 0,
        paidTotal: paidCouriers.get(c.id) ?? 0,
        balanceDue: balanceDue(
          netEarnings(totals.couriers.get(c.id)?.earned ?? 0, deductedCouriers.get(c.id) ?? 0),
          paidCouriers.get(c.id) ?? 0,
        ),
      })),
      merchants: merchants.map((m) => ({
        merchantId: m.id,
        name: m.name,
        email: m.email,
        phone: m.phone ?? "",
        bankName: m.bankName ?? "",
        bankAccountNumber: m.bankAccountNumber ?? "",
        walletNumber: m.walletNumber ?? "",
        isActive: m.isActive,
        approvalStatus: m.approvalStatus,
        baseFee: m.agreement?.baseFee ?? 8,
        perKmRate: m.agreement?.perKmRate ?? 1.5,
        feePayer: m.agreement?.feePayer ?? "MERCHANT",
        orderCount: totals.merchants.get(m.id)?.orders ?? 0,
        totalFees: totals.merchants.get(m.id)?.fees ?? 0,
        // Stores settle only the delivery fee; the goods value is never collected for them.
        settlementMode: "DELIVERY_ONLY" as const,
        // Goods value couriers collected for the store, and what the ledger settles with it.
        parcelTotal: totals.merchants.get(m.id)?.parcels ?? 0,
        settlementOwed: merchantSettlementOwed(totals.merchants.get(m.id), "DELIVERY_ONLY"),
        paidTotal: paidMerchants.get(m.id) ?? 0,
        balanceDue: balanceDue(
          merchantSettlementOwed(totals.merchants.get(m.id), "DELIVERY_ONLY"),
          paidMerchants.get(m.id) ?? 0,
        ),
      })),
      complaints,
      auditEntries,
      ads,
      staffUsers,
      serviceZones,
      zonePricingRules,
      sortingHubs,
    };
  }
}
