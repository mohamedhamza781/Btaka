import { commissionRatio } from "../../modules/finance/commission.ts";
import { presentImage } from "../cloudflare/media.ts";
import type {
  CourierRepository,
  CourierRequestRepository,
  CourierTaskRepository,
  IdempotencyStorePort,
} from "../../modules/dispatch/ports.ts";
import type {
  CourierAccount,
  CourierOrderRecord,
  LeaveOrShiftRequest,
  MaintenanceReport,
} from "../../modules/dispatch/types.ts";
import type { Address } from "../../shared/types.ts";
import { isPickupLeg } from "../../modules/dispatch/pickup-leg.ts";
import { ALLOWED_FROM, canAct } from "../../modules/orders/state-guards.ts";
import type { Prisma } from "@prisma/client";
import { legFeeTotals, pickupLegSnapshot, savePickupLegs } from "./leg-fees.ts";
import { activeDeductionTotal, driverDue, netEarnings, round2 } from "../../modules/finance/ledger.ts";
import { PrismaLedger } from "./ledger.adapter.ts";
import { dispatchBlocker } from "../../modules/orders/dispatch-rules.ts";
import { prisma } from "./client.ts";

/**
 * PostgreSQL / Prisma adapter implementing Courier, Task, Idempotency & Request Ports.
 */
const HIDDEN_RECIPIENT = { name: "", phone: "", address: {} as unknown as Address };

export class PrismaDispatchRepository
  implements
    CourierRepository,
    CourierTaskRepository,
    IdempotencyStorePort,
    CourierRequestRepository
{
  async findById(courierId: string): Promise<CourierAccount | null> {
    const row = await prisma.courier.findUnique({ where: { id: courierId } });
    if (!row) return null;
    return {
      courierId: row.id,
      name: row.name,
      phone: row.phone,
      zone: row.zone,
      vehicleType: row.vehicleType,
      maxWeightKg: row.maxWeightKg,
      isActive: row.isActive,
      isAvailable: row.isAvailable,
    };
  }

  async findByCourierId(courierId: string): Promise<CourierOrderRecord[]> {
    const rows = await prisma.order.findMany({
      where: { courierId },
      include: { payment: true },
    });
    return rows.map((row) => ({
      orderId: row.id,
      trackingNumber: row.trackingNumber,
      assignedCourierId: row.courierId,
      status: row.status,
      pickupAddress: row.senderAddress as unknown as Address,
      deliveryAddress: row.recipientAddress as unknown as Address,
      recipientName: row.recipientName,
      recipientPhone: row.recipientPhone,
      parcelBrief: row.parcelBrief,
      feeAmount: row.feeAmount,
      paymentMethod: row.payment?.method ?? "BANK_CARD",
      courierRating: null,
    }));
  }

  async findOrderById(orderId: string): Promise<CourierOrderRecord | null> {
    const row = await prisma.order.findUnique({
      where: { id: orderId },
      include: { payment: true },
    });
    if (!row) return null;
    return {
      orderId: row.id,
      trackingNumber: row.trackingNumber,
      assignedCourierId: row.courierId,
      status: row.status,
      pickupAddress: row.senderAddress as unknown as Address,
      deliveryAddress: row.recipientAddress as unknown as Address,
      recipientName: row.recipientName,
      recipientPhone: row.recipientPhone,
      parcelBrief: row.parcelBrief,
      feeAmount: row.feeAmount,
      paymentMethod: row.payment?.method ?? "BANK_CARD",
      courierRating: null,
    };
  }

  async saveOrder(
    order: CourierOrderRecord,
    fromStatus?: CourierOrderRecord["status"],
  ): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({
        where: {
          id: order.orderId,
          courierId: order.assignedCourierId,
          ...(fromStatus ? { status: fromStatus } : {}),
        },
        data: { status: order.status },
      });
      if (count === 0) return false;
      await tx.orderTimelineEvent.create({
        data: { orderId: order.orderId, status: order.status },
      });
      return true;
    });
  }

  async hasProcessed(idempotencyKey: string): Promise<boolean> {
    const existing = await prisma.idempotencyKey.findUnique({
      where: { key: idempotencyKey },
    });
    return existing !== null;
  }

  async markProcessed(idempotencyKey: string): Promise<void> {
    await prisma.idempotencyKey.upsert({
      where: { key: idempotencyKey },
      update: {},
      create: { key: idempotencyKey, orderId: "synced" },
    });
  }

  /** Stores the photo once, for the courier's own delivered order (Story 33). */
  async saveDeliveryProof(courierId: string, orderId: string, url: string): Promise<boolean> {
    const { count } = await prisma.order.updateMany({
      where: { id: orderId, courierId, status: "DELIVERED", deliveryProofUrl: null },
      data: { deliveryProofUrl: url },
    });
    return count === 1;
  }

  async saveMaintenanceReport(report: MaintenanceReport): Promise<void> {
    await prisma.maintenanceReport.create({
      data: {
        id: report.reportId,
        courierId: report.courierId,
        description: report.description,
        status: report.status,
        createdAt: report.createdAt,
      },
    });
  }

  async saveLeaveOrShiftRequest(request: LeaveOrShiftRequest): Promise<void> {
    await prisma.leaveRequest.create({
      data: {
        id: request.requestId,
        courierId: request.courierId,
        requestType: request.requestType,
        details: request.details,
        status: request.status,
        adminNote: request.adminNote,
        createdAt: request.createdAt,
      },
    });
  }

  /** Newest courier reports and requests, for staff (Story 27). */
  async listCourierRequests() {
    const include = { courier: { select: { name: true, phone: true } } };
    const newest = { orderBy: { createdAt: "desc" as const }, take: 100, include };
    const [reports, leaves] = await Promise.all([
      prisma.maintenanceReport.findMany(newest),
      prisma.leaveRequest.findMany(newest),
    ]);
    return [
      ...reports.map((r) => ({
        requestId: r.id,
        kind: "MAINTENANCE",
        courierName: r.courier.name,
        courierPhone: r.courier.phone,
        details: r.description,
        status: r.status,
        createdAt: r.createdAt,
      })),
      ...leaves.map((r) => ({
        requestId: r.id,
        kind: r.requestType,
        courierName: r.courier.name,
        courierPhone: r.courier.phone,
        details: r.details,
        status: r.status,
        createdAt: r.createdAt,
      })),
    ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  /** Closes an open request once. Returns its courier, or null if nothing was open. */
  async decideCourierRequest(requestId: string, status: "APPROVED" | "REJECTED" | "COMPLETED") {
    const where = { id: requestId };
    if (status === "COMPLETED") {
      const { count } = await prisma.maintenanceReport.updateMany({
        where: { ...where, status: { not: "COMPLETED" } },
        data: { status },
      });
      return count ? ((await prisma.maintenanceReport.findUnique({ where }))?.courierId ?? null) : null;
    }
    const { count } = await prisma.leaveRequest.updateMany({
      where: { ...where, status: "PENDING" },
      data: { status },
    });
    return count ? ((await prisma.leaveRequest.findUnique({ where }))?.courierId ?? null) : null;
  }

  /** Raw figures for the couriers section (Story 29). */
  async courierPerformanceData(from: Date, to: Date) {
    const [couriers, active, events, config] = await Promise.all([
      prisma.courier.findMany({ orderBy: { name: "asc" } }),
      prisma.order.groupBy({
        by: ["courierId"],
        where: { status: { in: ["COURIER_ASSIGNED", "PARCEL_PICKED_UP", "OUT_FOR_DELIVERY"] } },
        _count: { _all: true },
      }),
      prisma.orderTimelineEvent.findMany({
        where: { status: { in: ["DELIVERED", "DELIVERY_FAILED"] }, occurredAt: { gte: from, lt: to } },
        select: {
          orderId: true,
          status: true,
          order: { select: { courierId: true, driverFee: true, feeAmount: true } },
        },
      }),
      prisma.operationsConfig.findUnique({ where: { id: "singleton" } }),
    ]);
    const ratio = commissionRatio(config?.driverCommissionPct);
    const ratings = await prisma.orderRating.findMany({
      where: { orderId: { in: events.map((e) => e.orderId) } },
    });
    const legFees = [...(await legFeeTotals(prisma, { range: { gte: from, lt: to } })).entries()];
    return {
      legFees,
      couriers: couriers.map((c) => ({
        courierId: c.id,
        name: c.name,
        phone: c.phone,
        zone: c.zone,
        vehicleType: c.vehicleType as string,
        vehicleName: c.vehicleName ?? "",
        avatarUrl: presentImage(c.avatarUrl ?? null),
        isActive: c.isActive,
        isAvailable: c.isAvailable,
        shiftStart: c.shiftStart,
        shiftEnd: c.shiftEnd,
        activeTaskCount: active.find((a) => a.courierId === c.id)?._count._all ?? 0,
      })),
      deliveries: events.flatMap((e) =>
        e.order.courierId
          ? [{
              orderId: e.orderId,
              courierId: e.order.courierId,
              outcome: e.status as "DELIVERED" | "DELIVERY_FAILED",
              earned: driverDue(
                { feeAmount: Number(e.order.feeAmount), driverFee: e.order.driverFee === null ? null : Number(e.order.driverFee) },
                ratio,
              ),
            }]
          : [],
      ),
      ratings,
    };
  }

  async getDriverDashboard(courierId: string) {
    const [courier, assignedRows, availableRows, opsConfig] = await Promise.all([
      prisma.courier.findUnique({ where: { id: courierId } }),
      prisma.order.findMany({
        where: { courierId },
        orderBy: { createdAt: "desc" },
        include: { payment: true, merchant: { select: { agreement: { select: { settlementMode: true } } } } },
      }),
      prisma.order.findMany({
        where: {
          courierId: null,
          opsStatus: "APPROVED",
          status: { in: ["CREATED", "AWAITING_COURIER_ASSIGNMENT"] },
        },
        orderBy: { createdAt: "desc" },
        take: 20,
        include: { merchant: { select: { agreement: { select: { settlementMode: true } } } } },
      }),
      prisma.operationsConfig.findUnique({ where: { id: "singleton" } }),
    ]);

    if (!courier) return null;
    // The sorting point's contact person, so the courier can call before arriving.
    const hubNames = [...new Set(assignedRows.map((r) => r.sortingHub).filter((n): n is string => Boolean(n)))];
    const hubRows = hubNames.length ? await prisma.sortingHub.findMany({ where: { name: { in: hubNames } } }) : [];
    const hubPhone = new Map(hubRows.map((h) => [h.name, h.phone]));
    const hubContact = new Map(hubRows.map((h) => [h.name, h.contactName]));
    // The courier's share is the system-wide percentage unless staff set a fixed fee on the order.
    const shareRatio = commissionRatio(opsConfig?.driverCommissionPct);

    const mapOrder = (row: (typeof assignedRows)[number] | (typeof availableRows)[number]) => {
      // A parcel that failed or came back pays only what finance set for the return; its delivery fee is void.
      const closedWithoutDelivery = row.status === "DELIVERY_FAILED" || row.status === "CANCELLED";
      const driverFee = closedWithoutDelivery
        ? (row.courierReturnFee ?? 0)
        : (row.driverFee ?? Math.round(row.feeAmount * shareRatio * 100) / 100);
      return {
        orderId: row.id,
        trackingNumber: row.trackingNumber,
        status: row.status,
        courierAccept: row.courierAccept,
        parcelBrief: row.parcelBrief,
        serviceType: row.serviceType,
        sortingStage: row.sortingStage ?? null,
        sortingHub: row.sortingHub ?? null,
        sortingAddress: row.sortingAddress ?? null,
        batchId: row.assignBatchId ?? null,
        sortingPhone: (row.sortingHub && hubPhone.get(row.sortingHub)) || null,
        sortingContactName: (row.sortingHub && hubContact.get(row.sortingHub)) || null,
        driverFee,
        feePayer: row.feePayer,
        // The delivery fee is always paid in advance (AC 14.4); the goods value is never collected for a store.
        codAmount: 0,
        failureReason: row.failureReason,
        createdAt: row.createdAt,
        sender: {
          name: row.senderName,
          phone: row.senderPhone,
          address: row.senderAddress as unknown as Address,
        },
        recipient: isPickupLeg(row)
          ? HIDDEN_RECIPIENT
          : {
              name: row.recipientName,
              phone: row.recipientPhone,
              address: row.recipientAddress as unknown as Address,
            },
      };
    };

    const activeStatuses = new Set(["COURIER_ASSIGNED", "PARCEL_PICKED_UP", "OUT_FOR_DELIVERY"]);
    const activeOrders = assignedRows.filter((r) => activeStatuses.has(r.status)).map(mapOrder);
    const historyOrders = assignedRows.filter((r) => !activeStatuses.has(r.status)).map(mapOrder);
    const availableOrders = availableRows
      .filter((r) => r.readinessStatus !== "NEEDS_PREPARATION")
      .map(mapOrder);

    const delivered = historyOrders.filter((o) => o.status === "DELIVERED");
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayDelivered = delivered.filter((o) => new Date(o.createdAt) >= todayStart);

    const ledger = new PrismaLedger();
    const [deductions, payouts, ratings] = await Promise.all([
      ledger.deductions(courierId),
      ledger.list("COURIER", courierId),
      prisma.orderRating.findMany({
        where: { orderId: { in: assignedRows.map((r) => r.id) }, courierStars: { not: null } },
        select: { courierStars: true },
      }),
    ]);
    const deductedTotal = activeDeductionTotal(deductions);
    const sortingLegTotal = (await legFeeTotals(prisma, { courierId })).get(courierId) ?? 0;
    const earned = round2(delivered.reduce((sum, o) => sum + o.driverFee, 0) + sortingLegTotal);
    const paidTotal = payouts.reduce((sum, p) => sum + p.amount, 0);
    const earningsBalance = round2(netEarnings(earned, deductedTotal) - paidTotal);
    const codCustody = delivered.reduce((sum, o) => sum + o.codAmount, 0);
    const todayLegs = (await legFeeTotals(prisma, { courierId, range: { gte: todayStart, lt: new Date(todayStart.getTime() + 86_400_000) } })).get(courierId) ?? 0;
    const todayEarnings = round2(todayDelivered.reduce((sum, o) => sum + o.driverFee, 0) + todayLegs);
    const ratingCount = ratings.length;
    const ratingAverage =
      ratingCount > 0
        ? Math.round((ratings.reduce((sum, r) => sum + (r.courierStars ?? 0), 0) / ratingCount) * 10) / 10
        : null;
    const lastReqMs = courier.lastPayoutRequestAt ? courier.lastPayoutRequestAt.getTime() : null;
    // Orders staff moved to another courier in the last week, so this courier sees what happened.
    const redirects = await prisma.auditLog.findMany({
      where: {
        actionType: "ORDER_REDIRECTED",
        beforeState: { path: ["courierId"], equals: courierId },
        occurredAt: { gte: new Date(Date.now() - 7 * 86_400_000) },
      },
      orderBy: { occurredAt: "desc" },
      take: 20,
    });
    const redirectedOrders = redirects.map((e) => {
      const before = (e.beforeState ?? {}) as { trackingNumber?: string; route?: string };
      return {
        orderId: e.targetEntityId,
        trackingNumber: before.trackingNumber ?? "",
        route: before.route ?? "",
        at: e.occurredAt,
      };
    });
    // What finance set for parcels this courier carried back; already part of the balance.
    const returnFeeRows = await prisma.order.findMany({
      where: { courierId, courierReturnFee: { not: null } },
      orderBy: { courierReturnAt: "desc" },
      take: 50,
      select: { id: true, trackingNumber: true, courierReturnFee: true, courierReturnAt: true },
    });
    const returnFees = returnFeeRows.map((o) => ({
      orderId: o.id,
      trackingNumber: o.trackingNumber,
      amount: Number(o.courierReturnFee),
      at: o.courierReturnAt,
    }));
    const nextPayoutAllowedAt = lastReqMs ? new Date(lastReqMs + 7 * 86_400_000).toISOString() : null;

    return {
      redirectedOrders,
      /** The Operations number set in the settings, so the courier can always reach them. */
      supportPhone: opsConfig?.supportPhone ?? "",
      courier: {
        courierId: courier.id,
        name: courier.name,
        phone: courier.phone,
        zone: courier.zone,
        vehicleType: courier.vehicleType,
        maxWeightKg: courier.maxWeightKg,
        isAvailable: courier.isAvailable,
        isActive: courier.isActive,
        vehicleName: courier.vehicleName ?? "",
        shiftStart: courier.shiftStart,
        shiftEnd: courier.shiftEnd,
        avatarUrl: presentImage(courier.avatarUrl ?? null),
        completedCount: delivered.length,
        ratingAverage,
        ratingCount,
        bankName: courier.bankName ?? "",
        bankAccountNumber: courier.bankAccountNumber ?? "",
        walletNumber: courier.walletNumber ?? "",
        lastPayoutRequestAt: courier.lastPayoutRequestAt?.toISOString() ?? null,
        nextPayoutAllowedAt,
      },
      activeOrders,
      availableOrders,
      historyOrders,
      wallet: {
        earningsBalance,
        /** Earned on parcels carried from stores to sorting points; part of the balance. */
        sortingLegTotal,
        deductedTotal,
        paidTotal,
        payouts: payouts.map((p) => ({
          id: p.id,
          amount: p.amount,
          note: p.note,
          receiptUrl: p.receiptUrl ?? null,
          recordedBy: p.recordedBy,
          createdAt: p.createdAt,
        })),
        deductions: deductions.map((d) => ({
          id: d.id,
          orderId: d.orderId,
          trackingNumber: d.trackingNumber,
          parcelBrief: d.parcelBrief,
          amount: d.amount,
          reason: d.reason,
          note: d.note,
          createdAt: d.createdAt,
          voidedAt: d.voidedAt,
        })),
        returnFees,
        codCustody,
        todayEarnings,
        todayDeliveredCount: todayDelivered.length,
      },
    };
  }

  /**
   * The courier delivers a store's non-urgent parcel to the sorting centre. The parcel waits there for
   * Operations to route a delivery courier by area, and this courier is released from it.
   */
  async handoverToSorting(courierId: string, orderId: string) {
    return prisma.$transaction(async (tx) => {
      // The pickup leg is paid once the hand-over goes through; read it before the courier is released.
      const pickupLegs = (await pickupLegSnapshot(tx, [orderId])).filter((l) => l.courierId === courierId);
      const { count } = await tx.order.updateMany({
        where: {
          id: orderId,
          courierId,
          // A non-urgent parcel goes to the sorting centre whether or not Operations flagged it beforehand.
          serviceType: "STANDARD",
          OR: [{ sortingStage: null }, { sortingStage: "PICKUP_FOR_SORTING" }],
          courierAccept: "ACCEPTED",
          status: { in: ["COURIER_ASSIGNED", "PARCEL_PICKED_UP"] },
        },
        data: {
          sortingStage: "IN_SORTING_CENTER",
          status: "AWAITING_COURIER_ASSIGNMENT",
          courierId: null,
          courierAccept: "NONE",
        },
      });
      if (count === 0) return null;
      await savePickupLegs(tx, pickupLegs);
      const order = await tx.order.findUnique({ where: { id: orderId } });
      await tx.orderTimelineEvent.create({
        data: {
          orderId,
          status: "AWAITING_COURIER_ASSIGNMENT",
          note: `سلّم المندوب الطرد إلى نقطة الفرز${order?.sortingHub ? ` (${order.sortingHub})` : ""}`,
        },
      });
      return {
        trackingNumber: order?.trackingNumber ?? orderId,
        merchantId: order?.merchantId ?? null,
        hub: order?.sortingHub ?? null,
      };
    });
  }

  async acceptOrder(courierId: string, orderId: string) {
    const [target, courier] = await Promise.all([
      prisma.order.findUnique({ where: { id: orderId } }),
      prisma.courier.findUnique({ where: { id: courierId } }),
    ]);
    const blocker = target && courier ? dispatchBlocker(target, courier) : null;
    if (blocker) return { ok: false as const, messageAr: blocker };
    // Conditional update: two couriers cannot both win the same order.
    const { count } = await prisma.order.updateMany({
      where: {
        id: orderId,
        opsStatus: "APPROVED",
        status: { in: ALLOWED_FROM.courierAccept },
        OR: [{ courierId: null }, { courierId }],
        // A pending cancellation request is decided first; nobody is told a courier is on the way meanwhile.
        AND: [{ OR: [{ cancelRequest: null }, { cancelRequest: { not: "PENDING" } }] }],
      },
      data: { courierId, status: "COURIER_ASSIGNED", courierAccept: "ACCEPTED" },
    });
    if (count === 0) {
      return {
        ok: false as const,
        conflict: true as const,
        messageAr: "سبقك مندوب آخر لاستلام هذا الطلب أو لم يعد متاحاً",
      };
    }
    await prisma.orderTimelineEvent.create({
      data: { orderId, status: "COURIER_ASSIGNED", note: "قبل المندوب الطلب" },
    });
    const updated = await prisma.order.findUnique({ where: { id: orderId } });
    // The system-wide share is only needed when staff did not fix a fee on this order.
    const acceptConfig =
      updated && updated.driverFee === null
        ? await prisma.operationsConfig.findUnique({ where: { id: "singleton" } })
        : null;
    const sender = (updated?.senderAddress as Record<string, unknown>) ?? {};
    const recipient = (updated?.recipientAddress as Record<string, unknown>) ?? {};
    return {
      ok: true as const,
      order: updated
        ? {
            orderId: updated.id,
            trackingNumber: updated.trackingNumber,
            parcelBrief: updated.parcelBrief,
            serviceType: updated.serviceType,
            driverFee:
              updated.driverFee ??
              Math.round(updated.feeAmount * (commissionRatio(acceptConfig?.driverCommissionPct)) * 100) / 100,
            sender: { name: updated.senderName, phone: updated.senderPhone, address: sender },
            sortingStage: updated.sortingStage ?? null,
            sortingHub: updated.sortingHub ?? null,
            sortingAddress: updated.sortingAddress ?? null,
            recipient: isPickupLeg(updated)
              ? HIDDEN_RECIPIENT
              : { name: updated.recipientName, phone: updated.recipientPhone, address: recipient },
          }
        : null,
    };
  }

  async respondToAssignment(
    courierId: string,
    orderId: string,
    decision: "ACCEPTED" | "REJECTED",
    reason?: string,
  ) {
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order || order.courierId !== courierId) {
      return { ok: false as const, messageAr: "الطلب غير مسند لهذا السائق" };
    }
    if (!canAct("courierRespond", order.status)) {
      return { ok: false as const, messageAr: "لا يمكن الرد على الطلب في حالته الحالية" };
    }
    const accepted = decision === "ACCEPTED";
    const trimmedReason = reason?.trim() ?? "";
    if (!accepted && trimmedReason.length < 2) {
      return { ok: false as const, messageAr: "يرجى كتابة سبب رفض الطلب" };
    }
    const note = accepted
      ? "تم قبول الطلب من السائق وبدأت مراحل التوصيل"
      : `طلب رفض من المندوب: ${trimmedReason}`;
    const applied = await this.changeOwnOrder(
      {
        id: orderId,
        courierId,
        status: { in: ALLOWED_FROM.courierRespond },
        ...(accepted
          ? {
              courierAccept: { not: "ACCEPTED" },
              OR: [{ cancelRequest: null }, { cancelRequest: { not: "PENDING" } }],
            }
          : { courierAccept: { not: "REJECT_PENDING" } }),
      },
      accepted
        ? { courierAccept: "ACCEPTED" }
        : { courierAccept: "REJECT_PENDING", failureReason: trimmedReason },
      { orderId, status: "COURIER_ASSIGNED", note },
    );
    return applied
      ? { ok: true as const }
      : { ok: false as const, messageAr: "تغيرت حالة الطلب، يرجى تحديث الصفحة" };
  }

  /** Writes only if the order still matches `where`, so a stale read cannot overwrite it. */
  private async changeOwnOrder(
    where: Prisma.OrderWhereInput,
    data: Prisma.OrderUncheckedUpdateManyInput,
    event: Prisma.OrderTimelineEventUncheckedCreateInput,
  ): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      const { count } = await tx.order.updateMany({ where, data });
      if (count === 0) return false;
      await tx.orderTimelineEvent.create({ data: event });
      return true;
    });
  }

  async updateAvailability(courierId: string, isAvailable: boolean) {
    await prisma.courier.update({
      where: { id: courierId },
      data: { isAvailable },
    });
  }

  async failOrder(courierId: string, orderId: string, reason: string) {
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order || order.courierId !== courierId) {
      return { ok: false as const, messageAr: "الطلب غير مسند لهذا المندوب" };
    }
    if (!canAct("courierFail", order.status)) {
      return { ok: false as const, messageAr: "لا يمكن تسجيل تعذر التسليم لهذا الطلب" };
    }
    const applied = await this.changeOwnOrder(
      { id: orderId, courierId, status: { in: ALLOWED_FROM.courierFail } },
      { status: "DELIVERY_FAILED", failureReason: reason },
      { orderId, status: "DELIVERY_FAILED", note: reason },
    );
    return applied
      ? { ok: true as const }
      : { ok: false as const, messageAr: "تغيرت حالة الطلب، يرجى تحديث الصفحة" };
  }
}
