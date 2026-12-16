import { PrismaLedger } from "./ledger.adapter.ts";
import { FINISHED_PAGE_SIZE, FINISHED_STATUSES } from "../../modules/admin/order-paging.ts";
import { balanceDue, courierOwed, driverDue, merchantOwed } from "../../modules/finance/ledger.ts";
import type { Prisma } from "@prisma/client";
import type {
  AuditLogEntry,
  AuditLogPort,
} from "../../modules/iam/rbac-audit.ts";
import type {
  Complaint,
  ComplaintRepository,
} from "../../modules/support/complaints-and-notify.ts";
import { ALLOWED_FROM, canAct } from "../../modules/orders/state-guards.ts";
import { paymentBlocksDispatch, type PaymentDecision } from "../../modules/payments/review.ts";
import { resolveZoneFee } from "../../modules/pricing/zone-fee.ts";
import { presentImage } from "../cloudflare/media.ts";
import { dispatchBlocker } from "../../modules/orders/dispatch-rules.ts";
import { openRefundIfDue } from "./refunds.ts";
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
    driverCommissionPct = 75,
  ) {
    return prisma.operationsConfig.upsert({
      where: { id: "singleton" },
      update: { baseFee, perKmRate, driverCommissionPct },
      create: { id: "singleton", baseFee, perKmRate, driverCommissionPct },
    });
  }

  async updatePaymentSettings(input: {
    paymentBeneficiary: string;
    bankName: string;
    bankAccountNumber: string;
    walletName: string;
    walletNumber: string;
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
      const { count } = await tx.paymentTransaction.updateMany({
        where: { orderId: input.orderId, status: "PENDING_REVIEW" },
        data: {
          status: input.decision,
          reviewedAt: new Date(),
          reviewedBy: input.reviewerId,
          reviewNote: input.note ?? null,
        },
      });
      if (count === 0) return false;
      if (input.decision === "REJECTED") {
        const message = input.note || "لم يتم تأكيد إشعار التحويل";
        await tx.order.updateMany({
          where: { id: input.orderId, status: { in: ALLOWED_FROM.opsReject } },
          data: {
            status: "CANCELLED",
            opsStatus: "REJECTED",
            opsNote: message,
            failureReason: message,
          },
        });
      }
      const order = await tx.order.findUnique({ where: { id: input.orderId } });
      await tx.orderTimelineEvent.create({
        data: {
          orderId: input.orderId,
          status: order?.status ?? "CANCELLED",
          note:
            input.decision === "CONFIRMED"
              ? "تم تأكيد استلام الدفع"
              : `تم رفض إشعار الدفع${input.note ? `: ${input.note}` : ""}`,
        },
      });
      // The order may have been cancelled while the transfer waited for review.
      if (input.decision === "CONFIRMED") await openRefundIfDue(tx, input.orderId);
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
    if (order.opsStatus === "REJECTED" || !canAct("assign", order.status)) {
      return "لا يمكن تعيين سائق لهذا الطلب في حالته الحالية";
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

  /** Decides a refund once; an approval needs an amount within what was paid. */
  async decideRefund(refundId: string, status: "APPROVED" | "REJECTED", amount?: number): Promise<boolean> {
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
      const { count } = await tx.order.updateMany({
        where: { id: orderId, cancelRequest: "PENDING", status: { notIn: ["DELIVERED", "CANCELLED"] } },
        data: approved
          ? { cancelRequest: "APPROVED", status: "CANCELLED", failureReason: "أُلغي بطلب الزبون" }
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
      if (approved) await openRefundIfDue(tx, orderId);
      return { courierId: order?.courierId ?? null };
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
          opsStatus: { not: "REJECTED" },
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
          note: `Assigned to ${courier.name} — awaiting driver acceptance`,
        },
      });
      return true;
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
      if (!approved) await openRefundIfDue(tx, orderId);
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

  async listStaffUsers() {
    const rows = await prisma.staffUser.findMany({
      orderBy: { createdAt: "asc" },
    });
    return rows.map((s) => ({
      staffId: s.id,
      email: s.email,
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
    roleName: string;
    permissions: string[];
    isActive?: boolean;
    shiftStart?: string;
    shiftEnd?: string;
  }) {
    const s = await prisma.staffUser.upsert({
      where: { email: input.email.trim().toLowerCase() },
      update: {
        passwordHash: input.passwordHash,
        roleName: input.roleName,
        permissions: input.permissions,
        ...(typeof input.isActive === "boolean" ? { isActive: input.isActive } : {}),
        ...(input.shiftStart ? { shiftStart: input.shiftStart } : {}),
        ...(input.shiftEnd ? { shiftEnd: input.shiftEnd } : {}),
      },
      create: {
        email: input.email.trim().toLowerCase(),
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
    vehicleType: "BICYCLE" | "CAR" | "VAN" | "PICKUP_TRUCK";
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
  }) {
    return prisma.merchant.create({
      data: {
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

  async markReturnedToSender(orderId: string): Promise<boolean> {
    return prisma.$transaction(async (tx: Tx) => {
      const row = await tx.order.findUnique({ where: { id: orderId } });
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
      await tx.orderTimelineEvent.create({
        data: { orderId, status: "CANCELLED", note: "Returned to sender/merchant by Ops" },
      });
      await openRefundIfDue(tx, orderId);
      return true;
    });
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
  }) {
    return prisma.zonePricingRule.upsert({
      where: {
        fromZone_toZone: { fromZone: input.fromZone, toZone: input.toZone },
      },
      update: {
        fixedFee: input.fixedFee,
        expressFee: input.expressFee ?? null,
        isActive: true,
      },
      create: {
        fromZone: input.fromZone,
        toZone: input.toZone,
        fixedFee: input.fixedFee,
        expressFee: input.expressFee ?? null,
        isActive: true,
      },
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
    return resolveZoneFee(zones, rules, fromZone, toZone, serviceType);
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
        opsStatus: row.opsStatus,
        opsNote: row.opsNote,
        courierAccept: row.courierAccept,
        failureReason: row.failureReason ?? null,
        etaMinutes: row.etaMinutes,
        etaSetAt: row.etaSetAt,
        courierId: row.courierId,
        assignedCourierName: row.courier?.name ?? null,
        assignedCourierPhone: row.courier?.phone ?? null,
        driverFee: row.driverFee ?? null,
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
              status: row.payment.status,
              paidAt: row.payment.paidAt,
            }
          : null,
        timeline: row.timeline,
        createdAt: row.createdAt,
      };
    });
    return { orders, nextCursor: older.length > FINISHED_PAGE_SIZE ? page[page.length - 1].id : null };
  }

  async getOverview() {
    const [
      config,
      allOrders,
      couriers,
      merchants,
      complaints,
      auditEntries,
      ads,
      staffUsers,
      serviceZones,
      zonePricingRules,
    ] = await Promise.all([
        this.getOperationsConfig(),
        // Totals need every order, but only these few columns (AC 21.4).
        prisma.order.findMany({
          select: {
            status: true, courierId: true, merchantId: true, isB2B: true,
            feeAmount: true, driverFee: true, feePayer: true,
            payment: { select: { status: true } },
          },
        }),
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
      ]);

    const activeStatuses = new Set([
      "COURIER_ASSIGNED",
      "PARCEL_PICKED_UP",
      "OUT_FOR_DELIVERY",
    ]);
    const activeCountByCourier = new Map<string, number>();
    const deliveredCountByCourier = new Map<string, number>();
    const earningsByCourier = new Map<string, number>();
    const codByCourier = new Map<string, number>();
    const ordersByMerchant = new Map<string, { count: number; totalFees: number }>();

    const defaultDriverRatio = (config.driverCommissionPct ?? 75) / 100;
    const calcDriverDue = (feeAmount: number, explicitDriverFee?: number | null) =>
      explicitDriverFee !== null && explicitDriverFee !== undefined
        ? Math.round(explicitDriverFee * 100) / 100
        : Math.round(feeAmount * defaultDriverRatio * 100) / 100;

    let totalPlatformNet = 0;
    let totalCourierDues = 0;

    for (const o of allOrders) {
      if (o.courierId && activeStatuses.has(o.status)) {
        activeCountByCourier.set(
          o.courierId,
          (activeCountByCourier.get(o.courierId) ?? 0) + 1,
        );
      }
      if (o.courierId && o.status === "DELIVERED") {
        const driverFee = calcDriverDue(o.feeAmount, o.driverFee);
        deliveredCountByCourier.set(
          o.courierId,
          (deliveredCountByCourier.get(o.courierId) ?? 0) + 1,
        );
        earningsByCourier.set(o.courierId, (earningsByCourier.get(o.courierId) ?? 0) + driverFee);
        totalCourierDues += driverFee;
        totalPlatformNet += o.feeAmount - driverFee;
        if (o.feePayer === "CUSTOMER" && !o.payment) {
          codByCourier.set(o.courierId, (codByCourier.get(o.courierId) ?? 0) + o.feeAmount);
        }
      } else if (o.status === "DELIVERED") {
        const driverFee = calcDriverDue(o.feeAmount, o.driverFee);
        totalCourierDues += driverFee;
        totalPlatformNet += o.feeAmount - driverFee;
      }
      if (o.merchantId) {
        const prev = ordersByMerchant.get(o.merchantId) ?? { count: 0, totalFees: 0 };
        ordersByMerchant.set(o.merchantId, {
          count: prev.count + 1,
          totalFees: prev.totalFees + o.feeAmount,
        });
      }
    }

    const b2cCount = allOrders.filter((o) => !o.isB2B).length;
    const b2bCount = allOrders.filter((o) => o.isB2B).length;
    const deliveredOrders = allOrders.filter((o) => o.status === "DELIVERED");
    const failedOrders = allOrders.filter(
      (o) => o.status === "DELIVERY_FAILED" || o.status === "CANCELLED",
    );
    const totalRevenue = deliveredOrders.reduce((s, o) => s + o.feeAmount, 0);
    const platformCommission = Math.round(totalPlatformNet * 100) / 100;
    const roundedCourierDues = Math.round(totalCourierDues * 100) / 100;
    const closedTotal = deliveredOrders.length + failedOrders.length;
    const deliveryRate = closedTotal > 0 ? Math.round((deliveredOrders.length / closedTotal) * 100) : 100;
    const returnRate = closedTotal > 0 ? Math.round((failedOrders.length / closedTotal) * 100) : 0;

    const list = await this.listDashboardOrders(defaultDriverRatio);
    const ledger = new PrismaLedger();
    const [paidCouriers, paidMerchants] = await Promise.all([
      ledger.paidByParty("COURIER"),
      ledger.paidByParty("MERCHANT"),
    ]);
    const forLedger = allOrders.map((o) => ({
      courierId: o.courierId,
      merchantId: o.merchantId,
      status: o.status,
      feeAmount: o.feeAmount,
      driverFee: o.driverFee,
      paymentConfirmed: o.payment?.status === "CONFIRMED",
    }));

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
      b2cCount,
      b2bCount,
      kpis: {
        totalRevenue,
        platformCommission,
        totalCourierDues: roundedCourierDues,
        deliveredCount: deliveredOrders.length,
        failedCount: failedOrders.length,
        deliveryRate,
        returnRate,
      },
      orders: list.orders,
      olderOrdersCursor: list.nextCursor,
      couriers: couriers.map((c) => ({
        courierId: c.id,
        name: c.name,
        phone: c.phone,
        zone: c.zone,
        vehicleType: c.vehicleType,
        maxWeightKg: c.maxWeightKg,
        isActive: c.isActive,
        isAvailable: c.isAvailable,
        shiftStart: c.shiftStart,
        shiftEnd: c.shiftEnd,
        activeTaskCount: activeCountByCourier.get(c.id) ?? 0,
        deliveredCount: deliveredCountByCourier.get(c.id) ?? 0,
        earningsBalance: Math.round((earningsByCourier.get(c.id) ?? 0) * 100) / 100,
        codCustody: codByCourier.get(c.id) ?? 0,
        paidTotal: paidCouriers.get(c.id) ?? 0,
        balanceDue: balanceDue(
          courierOwed(forLedger.filter((o) => o.courierId === c.id), defaultDriverRatio),
          paidCouriers.get(c.id) ?? 0,
        ),
      })),
      merchants: merchants.map((m) => ({
        merchantId: m.id,
        name: m.name,
        email: m.email,
        isActive: m.isActive,
        baseFee: m.agreement?.baseFee ?? 8,
        perKmRate: m.agreement?.perKmRate ?? 1.5,
        feePayer: m.agreement?.feePayer ?? "MERCHANT",
        orderCount: ordersByMerchant.get(m.id)?.count ?? 0,
        totalFees: ordersByMerchant.get(m.id)?.totalFees ?? 0,
        paidTotal: paidMerchants.get(m.id) ?? 0,
        balanceDue: balanceDue(
          merchantOwed(forLedger.filter((o) => o.merchantId === m.id)),
          paidMerchants.get(m.id) ?? 0,
        ),
      })),
      complaints,
      auditEntries,
      ads,
      staffUsers,
      serviceZones,
      zonePricingRules,
    };
  }
}
