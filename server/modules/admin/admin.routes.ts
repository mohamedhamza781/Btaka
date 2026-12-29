import { commissionRatio } from "../finance/commission.ts";
import { notifyOrderCustomer } from "../support/notify-order-customer.ts";
import { getLiveB2CPorts } from "../orders/b2c.routes.ts";
import { quoteB2COrder } from "../orders/create-b2c-order.ts";
import type { B2COrder } from "../../shared/types.ts";
import { Router, type Response } from "express";
import { canAct, canSetStage, type StaffStage } from "../orders/state-guards.ts";
import { catchAsyncErrors } from "../../shared/http-errors.ts";
import { validate } from "../../shared/validation.ts";
import { adminSchemas } from "../../shared/schemas.ts";
import { currentStaff, OPS_PERMISSIONS } from "../iam/accounts.ts";
import { hashPassword, MIN_STAFF_PASSWORD_LENGTH } from "../iam/passwords.ts";
import { forbidden, unauthorized } from "../iam/session.ts";
import { PrismaAdminSupportRepository } from "../../adapters/prisma/admin-support-repository.adapter.ts";
import { PrismaDispatchRepository } from "../../adapters/prisma/dispatch-repository.adapter.ts";
import { PrismaMerchantRepository } from "../../adapters/prisma/merchant-repository.adapter.ts";
import { pushSubscriptions } from "../push/push.ts";
import { presentImage, storeImage } from "../../adapters/cloudflare/media.ts";
import { publishNotification } from "../support/realtime-hub.ts";
import { evaluateIntakeState, isValidTimeHHmm } from "../operations/intake-window.ts";
import {
  approveRefundWithAudit,
  assignCourierWithAudit,
} from "../iam/rbac-audit.ts";
import { adminUpdateComplaint, type ComplaintStatus } from "../support/complaints-and-notify.ts";
import { resolveZoneDistance, resolveZoneFee } from "../pricing/zone-fee.ts";
import {
  auditEntries,
  b2bOrders,
  b2cOrders,
  complaints,
  courierOrders,
  couriers,
  deliveryProofs,
  leaveRequests,
  maintenanceReports,
  merchantChats,
  nextId,
  operationsState,
  ratings,
  serviceZones,
  sortingHubs,
  zonePairRules,
} from "../../shared/store.ts";
import { PrismaLedger } from "../../adapters/prisma/ledger.adapter.ts";
import { isFinished, pageFinished } from "./order-paging.ts";
import {
  balanceDue,
  courierOwed,
  driverDue,
  MemoryLedger,
  netEarnings,
  merchantOwed,
  type LedgerRepository,
  type PartyType,
} from "../finance/ledger.ts";
import { periodRange, summarizeCouriers, type Period } from "../dispatch/performance.ts";
import { discountRepository } from "../pricing/discount-store.ts";
import { normalizeCode } from "../pricing/discounts.ts";
import { smsSender } from "../sms/sms-sender.ts";
import { paymentBlocksDispatch } from "../payments/review.ts";
import { withoutReceiptImage } from "../payments/receipt-view.ts";

export const adminRouter = catchAsyncErrors(Router());

/** Tells the courier who held the order that it went to someone else, and keeps a record for their app. */
async function announceRedirect(
  staffId: string,
  orderId: string,
  previousCourierId: string | null,
  nextCourierId: string | null,
): Promise<void> {
  if (!previousCourierId || previousCourierId === nextCourierId || !prismaAdminRepo) return;
  const brief = await prismaAdminRepo.orderBrief(orderId);
  await auditPort.append({
    entryId: nextId("aud"),
    actorId: staffId,
    actionType: "ORDER_REDIRECTED",
    targetEntityId: orderId,
    beforeState: { courierId: previousCourierId, trackingNumber: brief?.trackingNumber ?? "", route: brief?.route ?? "" },
    afterState: nextCourierId ? { toCourierId: nextCourierId } : { broadcast: true },
    occurredAt: new Date(),
  });
  publishNotification({
    channel: "courier",
    targetId: previousCourierId,
    eventType: "ORDER_REDIRECTED",
    titleAr: "تم توجيه الطلب لمندوب ثاني",
    bodyAr: "طلب كان مسنداً إليك لم يعد كذلك، تم توجيهه لمندوب ثاني.",
    orderId,
  });
}

/** What a courier reads when an assigned order is cancelled, with the support number set in the system. */
async function courierCancelBody(orderOrTracking: string): Promise<string> {
  const phone = (await currentConfig()).paymentSettings.supportPhone;
  // The courier is told about the cancellation without any tracking code or internal id.
  void orderOrTracking;
  return `تم إلغاء إحدى عملياتك.${phone ? ` للاستفسار تواصل مع الدعم الفني لبتكه: ${phone}` : ""}`;
}

function rejectState(res: Response): void {
  res.status(409).json({
    ok: false,
    error: "InvalidOrderState",
    messageAr: "لا يمكن تنفيذ الإجراء على الطلب في حالته الحالية",
  });
}

function rejectUnpaid(res: Response): void {
  res.status(409).json({
    ok: false,
    error: "PaymentNotConfirmed",
    messageAr: "يجب تأكيد استلام الدفع من إشعار التحويل أولاً",
  });
}

const DEDUCTION_LABELS = { DAMAGED: "كسر أو ضرر في الطرد", LOST: "فقدان الطرد", OTHER: "سبب آخر" } as const;

const PASSWORD_MESSAGE = `كلمة المرور يجب أن تكون ${MIN_STAFF_PASSWORD_LENGTH} أحرف على الأقل`;

function readNewPassword(raw: unknown): string | null {
  const password = typeof raw === "string" ? raw : "";
  return password.length >= MIN_STAFF_PASSWORD_LENGTH ? hashPassword(password) : null;
}

export const inMemoryAds: Array<{
  id: string;
  title: string;
  imageData: string;
  linkUrl: string | null;
  objectPos: string;
}> = [];

const useDb = Boolean(process.env.DATABASE_URL);
const prismaAdminRepo = useDb ? new PrismaAdminSupportRepository() : null;
const prismaMerchantRepo = useDb ? new PrismaMerchantRepository() : null;

/** Orders of the in-memory mode, shaped for the ledger. */
function memoryEarningOrders(partyType: PartyType, partyId: string) {
  return [...b2cOrders, ...b2bOrders]
    .filter((o) => {
      const order = o as { assignedCourierId?: string | null; courierId?: string | null; merchantId?: string };
      return partyType === "COURIER"
        ? (order.assignedCourierId ?? order.courierId) === partyId
        : order.merchantId === partyId;
    })
    .map((o) => ({
      status: o.status,
      feeAmount: (o as { quote?: { feeAmount: number } }).quote?.feeAmount ?? 0,
      driverFee: (o as { driverFee?: number }).driverFee,
      paymentConfirmed: (o as { receipt?: { status?: string } }).receipt?.status === "CONFIRMED",
    }));
}

export const ledger: LedgerRepository = useDb
  ? new PrismaLedger()
  : new MemoryLedger((partyType, partyId) =>
      partyType === "COURIER"
        ? courierOwed(memoryEarningOrders(partyType, partyId), commissionRatio(operationsState.driverCommissionPct))
        : merchantOwed(memoryEarningOrders(partyType, partyId)),
    );

const auditPort = {
  async append(entry: (typeof auditEntries)[number]) {
    if (prismaAdminRepo) {
      await prismaAdminRepo.append(entry);
      return;
    }
    auditEntries.push(entry);
  },
  async listAll() {
    if (prismaAdminRepo) {
      return prismaAdminRepo.listAll();
    }
    return auditEntries;
  },
};

const complaintPort = {
  async save(c: Parameters<PrismaAdminSupportRepository["save"]>[0]) {
    if (prismaAdminRepo) {
      await prismaAdminRepo.save(c);
      return;
    }
    complaints.set(c.complaintId, c);
  },
  async findById(id: string) {
    if (prismaAdminRepo) {
      return prismaAdminRepo.findById(id);
    }
    return complaints.get(id) ?? null;
  },
};

/** Stored configuration when a database exists; partial updates build on it. */
async function currentConfig(): Promise<typeof operationsState> {
  if (!prismaAdminRepo) return operationsState;
  const c = await prismaAdminRepo.getOperationsConfig();
  return {
    acceptingOrders: c.acceptingOrders,
    pauseMessageAr: c.pauseMessageAr,
    blackoutEnabled: c.blackoutEnabled,
    blackoutStart: c.blackoutStart,
    blackoutEnd: c.blackoutEnd,
    driverCommissionPct: c.driverCommissionPct,
    pricingRule: {
      baseFee: c.baseFee,
      perKmRate: c.perKmRate,
      expressMultiplier: c.expressMult,
      minFee: c.minFee,
    },
    paymentSettings: {
      paymentBeneficiary: c.paymentBeneficiary,
      bankName: c.bankName,
      bankAccountNumber: c.bankAccountNumber,
      walletName: c.walletName,
      walletNumber: c.walletNumber,
      supportPhone: c.supportPhone,
      paymentNoteAr: c.paymentNoteAr,
      paymentQr: c.paymentQr ?? "",
      bankTransferEnabled: c.bankTransferEnabled,
      eWalletEnabled: c.eWalletEnabled,
    },
  };
}

const PERMISSION_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^\/couriers\/[^/]+\/(shift|vehicle-name)$/, "dispatch:assign"],
  [/^\/(staff|couriers|merchants)(\/|$)/, "rbac:manage"],
  [/^\/(dispatch|orders|intake|courier-requests|discounts|sorting|sorting-hubs)(\/|$)/, "dispatch:assign"],
  [/^\/(refunds|finance)(\/|$)/, "refund:approve"],
  [/^\/couriers\/[^/]+\/bank$/, "refund:approve"],
  [/^\/(pricing|payment-settings|zones|zone-pricing)(\/|$)/, "pricing:edit"],
  [/^\/(complaints|ads|merchant-messages|customers)(\/|$)/, "support:manage"],
];

// Every admin route needs an active staff session; mutations also need a permission.
adminRouter.use(async (req, res, next) => {
  const staff = await currentStaff(req);
  if (!staff) {
    unauthorized(res);
    return;
  }
  const rule = PERMISSION_RULES.find(([pattern]) => pattern.test(req.path));
  const readOnly = req.method === "GET" && !req.path.startsWith("/staff");
  if (!readOnly && (!rule || !staff.permissions.includes(rule[1]))) {
    forbidden(res);
    return;
  }
  res.locals.staff = {
    staffId: staff.id,
    email: staff.login ?? staff.displayName,
    fullName: staff.fullName ?? "",
    roleName: staff.roleName ?? "",
    permissions: staff.permissions,
  };
  next();
});

function memoryDashboardOrders(after?: string) {
  const newestFirst = [...b2cOrders].sort((x, y) => +new Date(y.createdAt) - +new Date(x.createdAt));
  const shaped = newestFirst.map((o) => ({
    ...withoutReceiptImage(o),
    payment: o.receipt && { ...o.receipt, receiptUrl: null, hasReceipt: Boolean(o.receipt.receiptUrl) },
  }));
  const { page, nextCursor } = pageFinished(shaped, after);
  const open = after ? [] : shaped.filter((o) => !isFinished(o.status));
  const orders = [...open, ...page].map((o) => ({
    ...o,
    rating: ratings.find((r) => r.orderId === o.orderId) ?? null,
  }));
  return { orders, nextCursor };
}

const courierRequests = process.env.DATABASE_URL ? new PrismaDispatchRepository() : null;

/** The in-memory counterpart of the database list and decision. */
const memoryCourierRequests = {
  async listCourierRequests() {
    const who = (id: string) => couriers.find((c) => c.courierId === id);
    return [
      ...maintenanceReports.map((r) => ({ ...r, requestId: r.reportId, kind: "MAINTENANCE", details: r.description })),
      ...leaveRequests.map((r) => ({ ...r, kind: r.requestType })),
    ]
      .map((r) => ({
        requestId: r.requestId,
        kind: r.kind,
        courierName: who(r.courierId)?.name ?? "",
        courierPhone: who(r.courierId)?.phone ?? "",
        details: r.details,
        status: r.status,
        createdAt: r.createdAt,
      }))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  },
  async decideCourierRequest(requestId: string, status: "APPROVED" | "REJECTED" | "COMPLETED") {
    if (status === "COMPLETED") {
      const report = maintenanceReports.find((r) => r.reportId === requestId && r.status !== "COMPLETED");
      if (!report) return null;
      report.status = status;
      return report.courierId;
    }
    const request = leaveRequests.find((r) => r.requestId === requestId && r.status === "PENDING");
    if (!request) return null;
    request.status = status;
    return request.courierId;
  },
};

/** The in-memory counterpart: these orders name their courier instead of holding an id. */
function memoryPerformanceData(from: Date, to: Date) {
  const deliveries = b2cOrders.flatMap((o) => {
    const courier = couriers.find((c) => c.name === o.assignedCourierName);
    if (!courier) return [];
    return o.timeline
      .filter((e) => ["DELIVERED", "DELIVERY_FAILED"].includes(e.status))
      .filter((e) => new Date(e.occurredAt) >= from && new Date(e.occurredAt) < to)
      .map((e) => ({
        orderId: o.orderId,
        courierId: courier.courierId,
        outcome: e.status as "DELIVERED" | "DELIVERY_FAILED",
        earned: driverDue(
          { feeAmount: o.quote?.feeAmount ?? 0 },
          commissionRatio(operationsState.driverCommissionPct),
        ),
      }));
  });
  const profiles = couriers.map((c) => ({
    ...c,
    vehicleType: c.vehicleType as string,
    shiftStart: "08:00",
    shiftEnd: "16:00",
    activeTaskCount: b2cOrders.filter(
      (o) =>
        o.assignedCourierName === c.name &&
        ["COURIER_ASSIGNED", "PARCEL_PICKED_UP", "OUT_FOR_DELIVERY"].includes(o.status),
    ).length,
  }));
  return { couriers: profiles, deliveries, ratings };
}

adminRouter.get("/courier-performance", validate(adminSchemas.courierPerformance), async (req, res) => {
  const { from, to } = periodRange(req.query.period as Period, String(req.query.date));
  const data = courierRequests
    ? await courierRequests.courierPerformanceData(from, to)
    : memoryPerformanceData(from, to);
  const lifetime = prismaAdminRepo ? await prismaAdminRepo.courierLifetime() : {};
  const legFees = new Map<string, number>((data as { legFees?: Array<[string, number]> }).legFees ?? []);
  const couriers = summarizeCouriers(data.couriers, data.deliveries, data.ratings, legFees).map((c) => ({
    ...c,
    // The overall rating covers every delivery the courier ever made, not just the chosen period.
    overall: (lifetime as Record<string, unknown>)[c.courierId] ?? null,
  }));
  res.json({ ok: true, couriers });
});

adminRouter.get("/couriers/:courierId/profile", validate(adminSchemas.courierProfile), async (req, res) => {
  if (!prismaAdminRepo) {
    res.status(503).json({ ok: false, messageAr: "ملف المندوب يتطلب الاتصال بقاعدة البيانات" });
    return;
  }
  const profile = await prismaAdminRepo.courierProfile(req.params.courierId);
  if (!profile) {
    res.status(404).json({ ok: false, messageAr: "المندوب غير موجود" });
    return;
  }
  res.json({ ok: true, ...profile });
});

adminRouter.get("/courier-requests", validate(), async (_req, res) => {
  const requests = await (courierRequests ?? memoryCourierRequests).listCourierRequests();
  res.json({ ok: true, requests });
});

adminRouter.post(
  "/courier-requests/:requestId/decision",
  validate(adminSchemas.courierRequestDecision),
  async (req, res) => {
    const { requestId } = req.params;
    const status = req.body.status as "APPROVED" | "REJECTED" | "COMPLETED";
    const courierId = await (courierRequests ?? memoryCourierRequests).decideCourierRequest(requestId, status);
    if (!courierId) {
      rejectState(res);
      return;
    }
    await auditPort.append({
      entryId: nextId("aud"),
      actorId: res.locals.staff.staffId,
      actionType: "COURIER_REQUEST_DECIDED",
      targetEntityId: requestId,
      beforeState: null,
      afterState: { status },
      occurredAt: new Date(),
    });
    const answer =
      status === "COMPLETED" ? "تمت معالجة بلاغ الصيانة" : status === "APPROVED" ? "تمت الموافقة على طلبك" : "تم رفض طلبك";
    publishNotification({
      channel: "courier",
      targetId: courierId,
      eventType: "COURIER_REQUEST_DECIDED",
      titleAr: "رد العمليات",
      bodyAr: answer,
    });
    res.json({ ok: true, messageAr: "تم حفظ القرار وإشعار المندوب" });
  },
);

/** Older finished orders, one page at a time (AC 21.4). */
adminRouter.get("/orders", validate(adminSchemas.olderOrders), async (req, res) => {
  const after = String(req.query.after);
  if (!prismaAdminRepo) {
    const list = memoryDashboardOrders(after);
    res.json({ ok: true, orders: list.orders, olderOrdersCursor: list.nextCursor });
    return;
  }
  const config = await prismaAdminRepo.getOperationsConfig();
  const list = await prismaAdminRepo.listDashboardOrders(commissionRatio(config.driverCommissionPct), after);
  res.json({ ok: true, orders: list.orders, olderOrdersCursor: list.nextCursor });
});

adminRouter.get("/overview", validate(), async (_req, res) => {
  if (prismaAdminRepo) {
    const overview = await prismaAdminRepo.getOverview();
    const intake = evaluateIntakeState(overview);
    res.json({
      ok: true,
      ...overview,
      currentlyAcceptingOrders: intake.accepting,
      effectivePauseMessageAr: intake.accepting ? null : intake.pauseMessageAr,
    });
    return;
  }
  const intake = evaluateIntakeState(operationsState);
  const list = memoryDashboardOrders();
  const paidCouriers = await ledger.paidByParty("COURIER");
  const deductedCouriers = await ledger.deductedByCourier();
  res.json({
    ok: true,
    acceptingOrders: operationsState.acceptingOrders,
    pauseMessageAr: operationsState.pauseMessageAr,
    blackoutEnabled: operationsState.blackoutEnabled,
    blackoutStart: operationsState.blackoutStart,
    blackoutEnd: operationsState.blackoutEnd,
    currentlyAcceptingOrders: intake.accepting,
    effectivePauseMessageAr: intake.accepting ? null : intake.pauseMessageAr,
    driverCommissionPct: operationsState.driverCommissionPct,
    pricingRule: operationsState.pricingRule,
    paymentSettings: operationsState.paymentSettings,
    b2cCount: b2cOrders.length,
    b2bCount: b2bOrders.length,
    orders: list.orders,
    olderOrdersCursor: list.nextCursor,
    couriers: couriers.map((c) => {
      const paidTotal = paidCouriers.get(c.courierId) ?? 0;
      const deductedTotal = deductedCouriers.get(c.courierId) ?? 0;
      const earned = courierOwed(
        memoryEarningOrders("COURIER", c.courierId),
        commissionRatio(operationsState.driverCommissionPct),
      );
      const owed = netEarnings(earned, deductedTotal);
      return { ...c, earningsBalance: owed, deductedTotal, paidTotal, balanceDue: balanceDue(owed, paidTotal) };
    }),
    complaints: Array.from(complaints.values()),
    auditEntries,
    ads: inMemoryAds,
    serviceZones,
    sortingHubs,
    zonePricingRules: zonePairRules,
  });
});

/** The transfer notice of a customer or store order in memory mode, so unpaid orders of both kinds are held back. */
function memoryReceipt(orderId: string) {
  return (b2cOrders.find((o) => o.orderId === orderId) ?? b2bOrders.find((o) => o.orderId === orderId))?.receipt;
}

adminRouter.post("/dispatch", validate(adminSchemas.dispatch), async (req, res) => {
  const { orderId, courierId, driverFee, etaMinutes } = req.body as {
    orderId: string;
    courierId: string;
    driverFee?: number;
    etaMinutes?: number;
  };
  const parsedDriverFee =
    driverFee !== undefined && driverFee !== null && Number.isFinite(Number(driverFee))
      ? Number(driverFee)
      : undefined;
  const unpaid = prismaAdminRepo
    ? await prismaAdminRepo.hasUnconfirmedPayment(orderId)
    : paymentBlocksDispatch(memoryReceipt(orderId));
  if (unpaid) {
    rejectUnpaid(res);
    return;
  }
  if (prismaAdminRepo) {
    const blocker = await prismaAdminRepo.assignmentBlocker(orderId, courierId);
    if (blocker) {
      res.status(409).json({ ok: false, error: "InvalidOrderState", messageAr: blocker });
      return;
    }
  } else {
    const current = b2cOrders.find((o) => o.orderId === orderId);
    if (current && !canAct("assign", current.status)) {
      rejectState(res);
      return;
    }
  }
  const previousCourier = prismaAdminRepo ? await prismaAdminRepo.orderCourierId(orderId) : null;
  if (prismaAdminRepo && !(await prismaAdminRepo.assignCourier(orderId, courierId, parsedDriverFee, etaMinutes))) {
    rejectState(res);
    return;
  }
  await announceRedirect(res.locals.staff.staffId, orderId, previousCourier, courierId);
  const courier = couriers.find((c) => c.courierId === courierId);
  const result = await assignCourierWithAudit(
    {
      audit: auditPort,
      nextAuditId: () => nextId("aud"),
      now: () => new Date(),
      async applyAssign(targetOrderId) {
        if (prismaAdminRepo) return;
        const ord = b2cOrders.find((o) => o.orderId === targetOrderId);
        if (ord && courier) {
          ord.status = "COURIER_ASSIGNED";
          ord.assignedCourierName = courier.name;
          ord.timeline.push({ status: "COURIER_ASSIGNED", occurredAt: new Date() });
        }
      },
    },
    res.locals.staff,
    orderId,
    courierId,
  );
  if (!result.ok) {
    res.status(403).json({
      ...result,
      messageAr: "ليست لديك صلاحية توكيل المناديب من الإدارة",
    });
    return;
  }
  const ordSummary = b2cOrders.find((o) => o.orderId === orderId);
  const detailsText = ordSummary
    ? `: ${ordSummary.sender.address.area} ← ${ordSummary.recipient.address.area} · ${ordSummary.parcelBrief}`
    : "";
  publishNotification({
    channel: "courier",
    targetId: courierId,
    eventType: "PARCEL_ASSIGNED",
    titleAr: "طرد جديد مسند إليك",
    bodyAr: `تم إسناد الطرد${detailsText} إليك — يرجى القبول لبدء التوصيل.`,
    orderId,
    trackingNumber: ordSummary?.trackingNumber,
  });
  // Assigning a courier is an Operations step: the customer is told only once the courier accepts.
  res.json(result);
});

adminRouter.post("/dispatch/broadcast", validate(adminSchemas.dispatchBroadcast), async (req, res) => {
  const { orderId, driverFee, etaMinutes } = req.body as {
    orderId: string;
    driverFee?: number;
    etaMinutes?: number;
  };
  const parsedDriverFee =
    driverFee !== undefined && driverFee !== null && Number.isFinite(Number(driverFee))
      ? Number(driverFee)
      : undefined;
  const unpaid = prismaAdminRepo
    ? await prismaAdminRepo.hasUnconfirmedPayment(orderId)
    : paymentBlocksDispatch(memoryReceipt(orderId));
  if (unpaid) {
    rejectUnpaid(res);
    return;
  }

  let summary: {
    trackingNumber: string;
    fromArea: string;
    toArea: string;
    parcelBrief: string;
    serviceType: string;
    feeAmount: number;
    driverFee: number;
  } | null = null;

  if (prismaAdminRepo) {
    const previousCourier = await prismaAdminRepo.orderCourierId(orderId);
    summary = await prismaAdminRepo.broadcastOrder(orderId, parsedDriverFee, etaMinutes);
    if (!summary) {
      rejectState(res);
      return;
    }
    await announceRedirect(res.locals.staff.staffId, orderId, previousCourier, null);
  } else {
    const ord = b2cOrders.find((o) => o.orderId === orderId);
    if (!ord || !canAct("assign", ord.status)) {
      rejectState(res);
      return;
    }
    ord.status = "AWAITING_COURIER_ASSIGNMENT";
    ord.assignedCourierName = null;
    ord.timeline.push({ status: "AWAITING_COURIER_ASSIGNMENT", occurredAt: new Date() });
    summary = {
      trackingNumber: ord.trackingNumber,
      fromArea: ord.sender.address.area,
      toArea: ord.recipient.address.area,
      parcelBrief: ord.parcelBrief,
      serviceType: ord.serviceType,
      feeAmount: ord.quote.feeAmount,
      driverFee: parsedDriverFee ?? Math.round(ord.quote.feeAmount * commissionRatio(operationsState.driverCommissionPct) * 100) / 100,
    };
  }

  await auditPort.append({
    entryId: nextId("aud"),
    actorId: res.locals.staff.staffId,
    actionType: "DISPATCH_BROADCAST_OFFER",
    targetEntityId: orderId,
    beforeState: { status: "AWAITING_COURIER_ASSIGNMENT" },
    afterState: { broadcast: true, trackingNumber: summary.trackingNumber },
    occurredAt: new Date(),
  });

  const serviceLabel = summary.serviceType === "EXPRESS" ? "توصيل سريع فوري" : "توصيل قياسي";
  publishNotification({
    channel: "courier",
    targetId: null,
    eventType: "BROADCAST_ORDER_OFFER",
    titleAr: "طلب متاح للجميع",
    bodyAr: `${summary.fromArea} ← ${summary.toArea} | ${summary.parcelBrief} | ${serviceLabel} | أجرتك: ${summary.driverFee} ₪ — أول من يوافق يأخذه!`,
    orderId,
    trackingNumber: summary.trackingNumber,
  });

  res.json({ ok: true, orderId, summary, messageAr: "تم إرسال الطلب لجميع الكباتن المتاحين" });
});

adminRouter.get("/staff", validate(), async (_req, res) => {
  if (prismaAdminRepo) {
    const staffUsers = await prismaAdminRepo.listStaffUsers();
    res.json({ ok: true, staffUsers });
    return;
  }
  res.json({ ok: true, staffUsers: [res.locals.staff] });
});

adminRouter.post("/staff", validate(adminSchemas.createStaff), async (req, res) => {
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const fullName = String(req.body?.fullName ?? "").trim();
  const roleName = String(req.body?.roleName ?? "OperationsMonitor").trim();
  // Operations employees are never given permissions one by one: they all get the Operations set.
  const permissions = [...OPS_PERMISSIONS];
  const shiftStart = typeof req.body?.shiftStart === "string" ? req.body.shiftStart : "08:00";
  const shiftEnd = typeof req.body?.shiftEnd === "string" ? req.body.shiftEnd : "16:00";

  if (fullName.length < 2) {
    res.status(400).json({ ok: false, messageAr: "يرجى إدخال اسم الموظف ليظهر في سجل التدقيق" });
    return;
  }
  if (!email.includes("@")) {
    res.status(400).json({ ok: false, messageAr: "يرجى إدخال بريد إلكتروني صحيح" });
    return;
  }
  if (email === res.locals.staff.email) {
    forbidden(res);
    return;
  }
  const passwordHash = readNewPassword(req.body?.password);
  if (!passwordHash) {
    res.status(400).json({ ok: false, messageAr: PASSWORD_MESSAGE });
    return;
  }
  if (prismaAdminRepo) {
    const staff = await prismaAdminRepo.upsertStaffUser({
      email,
      fullName,
      passwordHash,
      roleName,
      permissions,
      isActive: true,
      shiftStart,
      shiftEnd,
    });
    res.status(201).json({ ok: true, staff });
    return;
  }
  res.status(201).json({
    ok: true,
    staff: { staffId: nextId("staff"), email, fullName, roleName, permissions, isActive: true, shiftStart, shiftEnd },
  });
});

adminRouter.patch("/staff/:staffId", validate(adminSchemas.updateStaff), async (req, res) => {
  const { staffId } = req.params;
  if (staffId === res.locals.staff.staffId) {
    forbidden(res);
    return;
  }
  const isActive =
    typeof req.body?.isActive === "boolean" ? req.body.isActive : undefined;
  const shiftStart =
    typeof req.body?.shiftStart === "string" ? req.body.shiftStart : undefined;
  const shiftEnd =
    typeof req.body?.shiftEnd === "string" ? req.body.shiftEnd : undefined;
  const fullName = typeof req.body?.fullName === "string" && req.body.fullName.trim().length >= 2 ? req.body.fullName.trim() : undefined;

  if (isActive === false) {
    for (const channel of ["admin", "ops"] as const) await pushSubscriptions().removeAccount(channel, staffId);
  }

  if (prismaAdminRepo) {
    const staff = await prismaAdminRepo.updateStaffUser(staffId, {
      fullName,
      isActive,
      shiftStart,
      shiftEnd,
    });
    res.json({ ok: true, staff });
    return;
  }
  res.json({ ok: true });
});

adminRouter.post("/refunds", validate(adminSchemas.refund), async (req, res) => {
  const { orderId, amount, status } = req.body as {
    orderId: string;
    amount: number;
    status: "APPROVED" | "REJECTED";
  };
  const refundId = nextId("ref");
  const result = await approveRefundWithAudit(
    {
      audit: auditPort,
      nextAuditId: () => nextId("aud"),
      now: () => new Date(),
      async applyRefund(refund) {
        if (prismaAdminRepo) {
          await prismaAdminRepo.recordRefund(refund);
        }
      },
    },
    res.locals.staff,
    {
      refundId,
      orderId,
      amount: Number(amount),
      method: "ORIGINAL_PAYMENT",
      status,
    },
  );
  res.json(result);
});

adminRouter.get("/merchant-messages", validate(), async (_req, res) => {
  if (prismaMerchantRepo) {
    res.json({ ok: true, threads: await prismaMerchantRepo.listThreads() });
    return;
  }
  const byMerchant = new Map<string, unknown[]>();
  for (const c of merchantChats) {
    const list = byMerchant.get(c.merchantId) ?? [];
    list.push({ id: c.id, sender: c.sender, text: c.text, at: c.at, hasAttachment: Boolean(c.attachment) });
    byMerchant.set(c.merchantId, list);
  }
  res.json({
    ok: true,
    threads: [...byMerchant].map(([merchantId, messages]) => ({ merchantId, merchantName: merchantId, messages })),
  });
});

adminRouter.get("/merchant-messages/:messageId/attachment", validate(adminSchemas.messageAttachment), async (req, res) => {
  const attachment = prismaMerchantRepo
    ? await prismaMerchantRepo.getMessageAttachment(req.params.messageId)
    : (merchantChats.find((c) => c.id === req.params.messageId)?.attachment ?? null);
  res.json({ ok: true, attachment });
});

adminRouter.post("/merchant-messages/:merchantId/reply", validate(adminSchemas.merchantReply), async (req, res) => {
  const text = String(req.body?.text ?? "").trim();
  if (prismaMerchantRepo) {
    res.status(201).json({ ok: true, message: await prismaMerchantRepo.addMessage(req.params.merchantId, text, null, "ADMIN") });
    return;
  }
  const msg = { id: nextId("chat"), merchantId: req.params.merchantId, sender: "ADMIN" as const, text, attachment: null, at: new Date() };
  merchantChats.push(msg);
  res.status(201).json({ ok: true, message: { id: msg.id, sender: msg.sender, text, at: msg.at, hasAttachment: false } });
});

adminRouter.get("/merchant-dues", validate(adminSchemas.merchantDues), async (req, res) => {
  const merchantId = typeof req.query.merchantId === "string" && req.query.merchantId ? req.query.merchantId : undefined;
  if (prismaAdminRepo) {
    const party = req.query.party === "B2B" || req.query.party === "B2C" ? req.query.party : "ALL";
    res.json({ ok: true, rows: await prismaAdminRepo.merchantDues(merchantId, party) });
    return;
  }
  // In-memory mode: the store orders kept in the demo data, with their payment notice.
  const rows = b2bOrders
    .filter((o) => !merchantId || o.merchantId === merchantId)
    .map((o) => {
      const receipt = (o as { receipt?: { status?: string; amount?: number; method?: string; transactionId?: string } }).receipt;
      return {
        orderId: o.orderId,
        trackingNumber: o.trackingNumber,
        merchantId: o.merchantId,
        merchantName: "—",
        partyType: "B2B",
        returned: false,
        settlementMode: "DELIVERY_ONLY",
        createdAt: new Date().toISOString(),
        status: o.status,
        opsStatus: "APPROVED",
        parcelBrief: o.parcelBrief,
        recipientName: o.recipient?.name ?? "",
        feeAmount: o.feeAmount ?? 0,
        parcelValue: 0,
        failureReason: null,
        returnStage: null,
        payment: receipt
          ? { transactionId: receipt.transactionId ?? "", amount: receipt.amount ?? o.feeAmount ?? 0, currency: "ILS", method: receipt.method ?? "E_WALLET", status: receipt.status, paidAt: null, hasReceipt: false, receiptUrl: null }
          : null,
        paidConfirmed: receipt?.status === "CONFIRMED" ? (receipt.amount ?? o.feeAmount ?? 0) : 0,
        refund: null,
      };
    });
  res.json({ ok: true, rows });
});

adminRouter.get("/refunds", validate(), async (_req, res) => {
  res.json({ ok: true, refunds: prismaAdminRepo ? await prismaAdminRepo.listPendingRefunds() : [] });
});

adminRouter.post("/refunds/:refundId/decision", validate(adminSchemas.refundDecision), async (req, res) => {
  const { refundId } = req.params;
  const status = req.body?.status === "APPROVED" ? "APPROVED" : "REJECTED";
  const amount = typeof req.body?.amount === "number" ? req.body.amount : undefined;
  const courierFee = typeof req.body?.courierFee === "number" ? req.body.courierFee : undefined;
  const refundOrder = prismaAdminRepo ? await prismaAdminRepo.refundOrder(refundId) : null;
  if (!prismaAdminRepo || !(await prismaAdminRepo.decideRefund(refundId, status, amount, courierFee))) {
    res.status(409).json({
      ok: false,
      messageAr: "تعذر تنفيذ القرار: تأكد من المبلغ (لا يتجاوز المدفوع) وأن الطلب لم يُعالج",
    });
    return;
  }
  await auditPort.append({
    entryId: nextId("aud"),
    actorId: res.locals.staff.staffId,
    actionType: "REFUND_DECISION",
    targetEntityId: refundId,
    beforeState: { status: "PENDING_REVIEW" },
    afterState: { status, amount: amount ?? null, courierFee: courierFee ?? null },
    occurredAt: new Date(),
  });
  if (refundOrder?.courierId && status === "APPROVED" && courierFee !== undefined) {
    publishNotification({
      channel: "courier",
      targetId: refundOrder.courierId,
      eventType: "RETURN_FEE_SET",
      titleAr: "أجرة المرتجع",
      bodyAr: `حُددت أجرتك عن المرتجع ${refundOrder.trackingNumber}: ${courierFee} ₪، وأُضيفت إلى محفظتك.`,
      orderId: refundOrder.orderId,
    });
  }
  if (refundOrder) {
    const kept = status === "APPROVED" && amount !== undefined ? Math.round((refundOrder.paid - amount) * 100) / 100 : 0;
    await notifyOrderCustomer({
      eventType: "RETURN_UPDATED",
      titleAr: "قرار الاسترجاع",
      bodyAr:
        status === "APPROVED"
          ? kept > 0
            ? `اعتُمد استرجاع طردك (${refundOrder.trackingNumber}): خُصم ${kept} ₪ من رسوم التوصيل ويُرجع لك ${amount} ₪.`
            : `اعتُمد استرجاع طردك (${refundOrder.trackingNumber}) ويُرجع لك ${amount ?? refundOrder.paid} ₪.`
          : `تعذر استرجاع المبلغ لطلبك (${refundOrder.trackingNumber}). تواصل مع الدعم لمعرفة السبب.`,
      orderId: refundOrder.orderId,
    });
  }
  res.json({ ok: true, messageAr: status === "APPROVED" ? "تم اعتماد الاسترجاع، حوّل المبلغ للدافع" : "تم رفض الاسترجاع" });
});

// Finance sent the refund to the number the customer typed; the transfer notice is shown to the customer.
adminRouter.post("/refunds/:refundId/transfer", validate(adminSchemas.refundTransfer), async (req, res) => {
  const receipt = typeof req.body?.receiptUrl === "string" && req.body.receiptUrl ? await storeImage(req.body.receiptUrl, "receipts") : null;
  const done = prismaAdminRepo ? await prismaAdminRepo.markRefundTransferred(req.params.refundId, receipt) : null;
  if (!done) {
    res.status(409).json({
      ok: false,
      messageAr: "تعذر تسجيل التحويل: يجب أن يكون الاسترجاع معتمداً، وأن يكون العميل قد أدخل رقم التحويل، ولم يُحوَّل من قبل",
    });
    return;
  }
  await auditPort.append({
    entryId: nextId("aud"),
    actorId: res.locals.staff.staffId,
    actionType: "REFUND_TRANSFERRED",
    targetEntityId: req.params.refundId,
    beforeState: { transferred: false },
    afterState: { amount: done.amount, hasReceipt: Boolean(receipt) },
    occurredAt: new Date(),
  });
  await notifyOrderCustomer({
    eventType: "RETURN_UPDATED",
    titleAr: "تم تحويل المبلغ المسترجع",
    bodyAr: `حوّلنا لك ${done.amount} ₪ عن الطلب (${done.trackingNumber})${receipt ? " وأرفقنا إشعار التحويل في تفاصيل الطلب" : ""}.`,
    orderId: done.orderId,
  });
  res.json({ ok: true, messageAr: "تم تسجيل التحويل وإشعار العميل" });
});

adminRouter.get("/cancel-requests", validate(), async (_req, res) => {
  res.json({ ok: true, requests: prismaAdminRepo ? await prismaAdminRepo.listCancelRequests() : [] });
});

// The customer phoned support after the courier was on the way: staff cancel and decide the deduction.
adminRouter.post("/orders/:orderId/staff-cancel", validate(adminSchemas.staffCancel), async (req, res) => {
  const { orderId } = req.params;
  const deduction = Number(req.body?.deduction ?? 0);
  const note = (typeof req.body?.note === "string" && req.body.note.trim()) || "أُلغي بطلب الزبون عبر الدعم الفني";
  const result = prismaAdminRepo ? await prismaAdminRepo.staffCancelOrder(orderId, deduction, note) : null;
  if (!result) {
    rejectState(res);
    return;
  }
  await auditPort.append({
    entryId: nextId("aud"),
    actorId: res.locals.staff.staffId,
    actionType: "STAFF_CANCEL_ORDER",
    targetEntityId: orderId,
    beforeState: { courierId: result.courierId },
    afterState: { deduction, note },
    occurredAt: new Date(),
  });
  if (result.courierId) {
    publishNotification({
      channel: "courier",
      targetId: result.courierId,
      eventType: "ORDER_CANCELLED",
      titleAr: "تم إلغاء العملية",
      bodyAr: await courierCancelBody(result.trackingNumber),
      orderId,
    });
  }
  await notifyOrderCustomer({
    eventType: "CANCEL_REQUEST_DECIDED",
    titleAr: "تم إلغاء طلبك",
    bodyAr:
      deduction > 0
        ? `تم إلغاء الطلب. خُصم ${deduction} ₪ من رسوم التوصيل ويُرجع لك الباقي.`
        : "تم إلغاء الطلب ويُرجع لك المبلغ كاملاً.",
    orderId,
  });
  res.json({ ok: true, messageAr: "تم إلغاء الطلب وإشعار المندوب والزبون" });
});

adminRouter.post("/orders/:orderId/cancel-decision", validate(adminSchemas.cancelDecision), async (req, res) => {
  const { orderId } = req.params;
  const decision = req.body?.decision === "APPROVED" ? "APPROVED" : "REJECTED";
  const result = prismaAdminRepo ? await prismaAdminRepo.decideCancelRequest(orderId, decision) : null;
  if (!result) {
    rejectState(res);
    return;
  }
  await auditPort.append({
    entryId: nextId("aud"),
    actorId: res.locals.staff.staffId,
    actionType: "CANCEL_REQUEST_DECISION",
    targetEntityId: orderId,
    beforeState: { cancelRequest: "PENDING" },
    afterState: { decision },
    occurredAt: new Date(),
  });
  if (decision === "APPROVED" && result.courierId) {
    publishNotification({
      channel: "courier",
      targetId: result.courierId,
      eventType: "ORDER_CANCELLED",
      titleAr: "تم إلغاء العملية",
      bodyAr: await courierCancelBody(orderId),
      orderId,
    });
  }
  await notifyOrderCustomer({
    eventType: "CANCEL_REQUEST_DECIDED",
    titleAr: decision === "APPROVED" ? "تم إلغاء طلبك" : "تعذر إلغاء طلبك",
    bodyAr: decision === "APPROVED" ? "وافقت العمليات على الإلغاء." : "الطلب مستمر في التوصيل.",
    orderId,
  });
  res.json({ ok: true, messageAr: decision === "APPROVED" ? "تم إلغاء الطلب" : "تم رفض طلب الإلغاء" });
});

adminRouter.post("/intake", validate(adminSchemas.intake), async (req, res) => {
  const current = await currentConfig();
  const acceptingOrders =
    typeof req.body?.acceptingOrders === "boolean"
      ? req.body.acceptingOrders
      : current.acceptingOrders;
  const pauseMessageAr =
    typeof req.body?.pauseMessageAr === "string" && req.body.pauseMessageAr.trim()
      ? req.body.pauseMessageAr.trim()
      : current.pauseMessageAr;
  const blackoutEnabled =
    typeof req.body?.blackoutEnabled === "boolean"
      ? req.body.blackoutEnabled
      : current.blackoutEnabled;
  const blackoutStart =
    typeof req.body?.blackoutStart === "string"
      ? req.body.blackoutStart.trim()
      : current.blackoutStart;
  const blackoutEnd =
    typeof req.body?.blackoutEnd === "string"
      ? req.body.blackoutEnd.trim()
      : current.blackoutEnd;

  if (!isValidTimeHHmm(blackoutStart) || !isValidTimeHHmm(blackoutEnd)) {
    res.status(400).json({
      ok: false,
      messageAr: "صيغة وقت الإيقاف المجدول غير صالحة (يجب أن تكون HH:mm مثل 22:00)",
    });
    return;
  }

  operationsState.acceptingOrders = acceptingOrders;
  operationsState.pauseMessageAr = pauseMessageAr;
  operationsState.blackoutEnabled = blackoutEnabled;
  operationsState.blackoutStart = blackoutStart;
  operationsState.blackoutEnd = blackoutEnd;

  if (prismaAdminRepo) {
    const config = await prismaAdminRepo.updateIntake(acceptingOrders, pauseMessageAr, {
      blackoutEnabled,
      blackoutStart,
      blackoutEnd,
    });
    const intake = evaluateIntakeState(config);
    res.json({
      ok: true,
      acceptingOrders: config.acceptingOrders,
      pauseMessageAr: config.pauseMessageAr,
      blackoutEnabled: config.blackoutEnabled,
      blackoutStart: config.blackoutStart,
      blackoutEnd: config.blackoutEnd,
      currentlyAcceptingOrders: intake.accepting,
    });
    return;
  }

  const intake = evaluateIntakeState(operationsState);
  res.json({
    ok: true,
    acceptingOrders: operationsState.acceptingOrders,
    pauseMessageAr: operationsState.pauseMessageAr,
    blackoutEnabled: operationsState.blackoutEnabled,
    blackoutStart: operationsState.blackoutStart,
    blackoutEnd: operationsState.blackoutEnd,
    currentlyAcceptingOrders: intake.accepting,
  });
});

adminRouter.post("/pricing", validate(adminSchemas.pricing), async (req, res) => {
  const current = await currentConfig();
  const baseFee = Number(req.body?.baseFee ?? current.pricingRule.baseFee);
  const perKmRate = Number(req.body?.perKmRate ?? current.pricingRule.perKmRate);
  // Left unchanged when the request does not carry it; never replaced by a built-in value.
  const driverCommissionPct: number | null =
    req.body?.driverCommissionPct !== undefined ? Number(req.body.driverCommissionPct) : current.driverCommissionPct;
  operationsState.pricingRule = { ...operationsState.pricingRule, baseFee, perKmRate };
  operationsState.driverCommissionPct = driverCommissionPct;

  if (prismaAdminRepo) {
    const config = await prismaAdminRepo.updatePricing(
      baseFee,
      perKmRate,
      driverCommissionPct,
    );
    res.json({
      ok: true,
      driverCommissionPct: config.driverCommissionPct,
      pricingRule: {
        baseFee: config.baseFee,
        perKmRate: config.perKmRate,
        expressMultiplier: config.expressMult,
        minimumFee: config.minFee,
      },
    });
    return;
  }

  res.json({
    ok: true,
    driverCommissionPct: operationsState.driverCommissionPct,
    pricingRule: operationsState.pricingRule,
  });
});

adminRouter.post("/payment-settings", validate(adminSchemas.paymentSettings), async (req, res) => {
  const saved = (await currentConfig()).paymentSettings;
  // An empty string clears a field; an omitted one keeps its stored value.
  const input = {
    paymentBeneficiary: typeof req.body?.paymentBeneficiary === "string" ? req.body.paymentBeneficiary.trim() : saved.paymentBeneficiary,
    bankName: typeof req.body?.bankName === "string" ? req.body.bankName.trim() : saved.bankName,
    bankAccountNumber: typeof req.body?.bankAccountNumber === "string" ? req.body.bankAccountNumber.trim() : saved.bankAccountNumber,
    walletName: typeof req.body?.walletName === "string" ? req.body.walletName.trim() : saved.walletName,
    walletNumber: typeof req.body?.walletNumber === "string" ? req.body.walletNumber.trim() : saved.walletNumber,
    supportPhone: typeof req.body?.supportPhone === "string" ? req.body.supportPhone.trim() : saved.supportPhone,
    paymentNoteAr: typeof req.body?.paymentNoteAr === "string" ? req.body.paymentNoteAr.trim() : saved.paymentNoteAr,
    bankTransferEnabled:
      typeof req.body?.bankTransferEnabled === "boolean" ? req.body.bankTransferEnabled : saved.bankTransferEnabled,
    eWalletEnabled:
      typeof req.body?.eWalletEnabled === "boolean" ? req.body.eWalletEnabled : saved.eWalletEnabled,
    paymentQr: typeof req.body?.paymentQr === "string" ? req.body.paymentQr : saved.paymentQr,
  };
  // The dashboard sends the signed link back when the QR is unchanged.
  if (input.paymentQr.startsWith("https://")) input.paymentQr = saved.paymentQr;
  else if (input.paymentQr && prismaAdminRepo) input.paymentQr = await storeImage(input.paymentQr, "payment-qr");
  operationsState.paymentSettings = input;

  if (prismaAdminRepo) {
    const config = await prismaAdminRepo.updatePaymentSettings(input);
    res.json({
      ok: true,
      paymentSettings: {
        paymentBeneficiary: config.paymentBeneficiary,
        bankName: config.bankName,
        bankAccountNumber: config.bankAccountNumber,
        walletName: config.walletName,
        walletNumber: config.walletNumber,
        supportPhone: config.supportPhone,
        paymentNoteAr: config.paymentNoteAr,
        paymentQr: presentImage(config.paymentQr) ?? "",
        bankTransferEnabled: config.bankTransferEnabled,
        eWalletEnabled: config.eWalletEnabled,
      },
    });
    return;
  }

  res.json({ ok: true, paymentSettings: operationsState.paymentSettings });
});

adminRouter.post("/complaints/:complaintId/reply", validate(adminSchemas.complaintReply), async (req, res) => {
  const result = await adminUpdateComplaint(
    {
      complaints: complaintPort,
      nextId,
      now: () => new Date(),
    },
    {
      complaintId: req.params.complaintId,
      nextStatus: (req.body?.nextStatus ?? "IN_PROGRESS") as ComplaintStatus,
      replyMessage: String(req.body?.replyMessage ?? ""),
    },
  );
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
});

adminRouter.post("/ads", validate(adminSchemas.createAd), async (req, res) => {
  const title = String(req.body?.title ?? "").trim() || "إعلان بتكه";
  const imageData = String(req.body?.imageData ?? "");
  const linkUrl = req.body?.linkUrl ? String(req.body.linkUrl).trim() : null;
  const objectPos = String(req.body?.objectPos ?? "center");

  if (!/^data:image\/(png|jpe?g|webp);base64,/i.test(imageData)) {
    res.status(400).json({ ok: false, messageAr: "يرجى اختيار صورة صالحة" });
    return;
  }

  if (prismaAdminRepo) {
    const stored = await storeImage(imageData, "ads");
    const created = await prismaAdminRepo.createAd({ title, imageData: stored, linkUrl, objectPos });
    const ad = { ...created, imageData: presentImage(created.imageData) };
    res.status(201).json({ ok: true, ad });
    return;
  }

  const ad = { id: nextId("ad"), title, imageData, linkUrl, objectPos };
  inMemoryAds.unshift(ad);
  res.status(201).json({ ok: true, ad });
});

adminRouter.delete("/ads/:adId", validate(adminSchemas.deleteAd), async (req, res) => {
  const { adId } = req.params;
  if (prismaAdminRepo) {
    await prismaAdminRepo.deleteAd(adId);
    res.json({ ok: true });
    return;
  }
  const idx = inMemoryAds.findIndex((a) => a.id === adId);
  if (idx >= 0) inMemoryAds.splice(idx, 1);
  res.json({ ok: true });
});

adminRouter.post("/couriers", validate(adminSchemas.createCourier), async (req, res) => {
  const name = String(req.body?.name ?? "").trim();
  const phone = String(req.body?.phone ?? "").trim();
  const zone = String(req.body?.zone ?? "غزة").trim();
  const vehicleType = String(req.body?.vehicleType ?? "CAR") as
    | "BICYCLE"
    | "ELECTRIC_BIKE"
    | "CAR"
    | "VAN"
    | "PICKUP_TRUCK";
  const maxWeightKg = Number(req.body?.maxWeightKg ?? 100);
  const shiftStart = typeof req.body?.shiftStart === "string" ? req.body.shiftStart : "08:00";
  const shiftEnd = typeof req.body?.shiftEnd === "string" ? req.body.shiftEnd : "16:00";

  if (name.length < 2 || phone.length < 7) {
    res.status(400).json({ ok: false, messageAr: "يرجى إدخال اسم ورقم جوال السائق" });
    return;
  }

  const passwordHash = readNewPassword(req.body?.password);
  if (!passwordHash) {
    res.status(400).json({ ok: false, messageAr: PASSWORD_MESSAGE });
    return;
  }

  if (prismaAdminRepo) {
    try {
      const courier = await prismaAdminRepo.createCourier({
        passwordHash,
        name,
        phone,
        zone,
        vehicleType,
        maxWeightKg,
        shiftStart,
        shiftEnd,
      });
      res.status(201).json({ ok: true, courier: { ...courier, passwordHash: undefined } });
    } catch {
      res.status(400).json({ ok: false, messageAr: "رقم الجوال مسجل مسبقاً" });
    }
    return;
  }

  const c = {
    courierId: nextId("drv"),
    name,
    phone,
    zone,
    vehicleType,
    maxWeightKg,
    isActive: true,
    isAvailable: true,
  };
  couriers.push(c);
  res.status(201).json({ ok: true, courier: c });
});

adminRouter.patch("/couriers/:courierId/active", validate(adminSchemas.courierActive), async (req, res) => {
  const isActive = Boolean(req.body?.isActive);
  if (prismaAdminRepo) {
    await prismaAdminRepo.toggleCourierActive(req.params.courierId, isActive);
  } else {
    const c = couriers.find((x) => x.courierId === req.params.courierId);
    if (c) c.isActive = isActive;
  }
  if (!isActive) await pushSubscriptions().removeAccount("courier", req.params.courierId);
  res.json({ ok: true, isActive });
});

adminRouter.patch("/couriers/:courierId/vehicle-name", validate(adminSchemas.courierVehicleName), async (req, res) => {
  const vehicleName = String(req.body.vehicleName).trim();
  if (prismaAdminRepo) {
    await prismaAdminRepo.setCourierVehicleName(req.params.courierId, vehicleName);
  } else {
    const mem = couriers.find((c) => c.courierId === req.params.courierId) as { vehicleName?: string } | undefined;
    if (mem) mem.vehicleName = vehicleName;
  }
  publishNotification({
    channel: "courier",
    targetId: req.params.courierId,
    eventType: "VEHICLE_UPDATED",
    titleAr: "تحديث بيانات المركبة",
    bodyAr: vehicleName ? `تم تحديد مركبتك: ${vehicleName}` : "تم مسح اسم المركبة المسجلة لك",
  });
  res.json({ ok: true, vehicleName });
});

adminRouter.get("/couriers-live", validate(), async (_req, res) => {
  if (!prismaAdminRepo) {
    res.json({ ok: true, couriers: [] });
    return;
  }
  res.json({ ok: true, couriers: await prismaAdminRepo.courierLiveStatus() });
});

adminRouter.get("/customers", validate(), async (_req, res) => {
  if (!prismaAdminRepo) {
    res.status(503).json({ ok: false, messageAr: "قائمة العملاء تتطلب الاتصال بقاعدة البيانات" });
    return;
  }
  res.json({ ok: true, customers: await prismaAdminRepo.listCustomers() });
});

// Staff message customers by SMS: one customer, a hand-picked group, or everyone selected in the list.
adminRouter.post("/customers/sms", validate(adminSchemas.customerSms), async (req, res) => {
  const sms = smsSender();
  if (!prismaAdminRepo || !sms) {
    res.status(503).json({ ok: false, messageAr: "خدمة الرسائل النصية غير مفعلة حالياً" });
    return;
  }
  const { customerIds, message } = req.body as { customerIds: string[]; message: string };
  const phones = await prismaAdminRepo.customerPhones(customerIds);
  let sent = 0;
  let failed = 0;
  // A few at a time keeps the provider happy without making a large campaign slow.
  for (let i = 0; i < phones.length; i += 5) {
    const results = await Promise.all(phones.slice(i, i + 5).map((phone) => sms.send(phone, message)));
    for (const ok of results) {
      if (ok) sent += 1;
      else failed += 1;
    }
  }
  const skipped = customerIds.length - phones.length;
  await auditPort.append({
    entryId: nextId("aud"),
    actorId: res.locals.staff.staffId,
    actionType: "CUSTOMER_SMS_SENT",
    targetEntityId: customerIds.length === 1 ? customerIds[0] : "bulk",
    beforeState: { selected: customerIds.length },
    afterState: { sent, failed, skipped, length: message.length },
    occurredAt: new Date(),
  });
  res.json({
    ok: sent > 0 || phones.length === 0,
    sent,
    failed,
    skipped,
    messageAr:
      sent === 0
        ? "لم تُرسل أي رسالة، تحقق من إعدادات الرسائل النصية"
        : `أُرسلت ${sent} رسالة${failed ? ` وفشل ${failed}` : ""}${skipped ? ` وتخطّينا ${skipped} (موقوف أو بدون رقم)` : ""}`,
  });
});

adminRouter.get("/reports/couriers", validate(adminSchemas.courierReport), async (req, res) => {
  const { from, to } = req.query as { from: string; to: string };
  if (from > to) {
    res.status(400).json({ ok: false, messageAr: "تاريخ البداية يجب أن يسبق تاريخ النهاية" });
    return;
  }
  if (!prismaAdminRepo) {
    res.status(503).json({ ok: false, messageAr: "التقرير يتطلب الاتصال بقاعدة البيانات" });
    return;
  }
  res.json({ ok: true, from, to, rows: await prismaAdminRepo.courierReport(from, to) });
});

adminRouter.patch("/couriers/:courierId/shift", validate(adminSchemas.courierShift), async (req, res) => {
  const shiftStart = String(req.body?.shiftStart ?? "08:00");
  const shiftEnd = String(req.body?.shiftEnd ?? "16:00");
  if (prismaAdminRepo) {
    await prismaAdminRepo.updateCourierShift(req.params.courierId, shiftStart, shiftEnd);
  }
  res.json({ ok: true, shiftStart, shiftEnd });
});

adminRouter.post("/merchants", validate(adminSchemas.createMerchant), async (req, res) => {
  const name = String(req.body?.name ?? "").trim();
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const baseFee = Number(req.body?.baseFee ?? 8);
  const perKmRate = Number(req.body?.perKmRate ?? 1.5);
  if (name.length < 2 || !email.includes("@")) {
    res.status(400).json({ ok: false, messageAr: "يرجى إدخال اسم المتجر وبريد إلكتروني صحيح" });
    return;
  }

  const passwordHash = readNewPassword(req.body?.password);
  if (!passwordHash) {
    res.status(400).json({ ok: false, messageAr: PASSWORD_MESSAGE });
    return;
  }

  if (prismaAdminRepo) {
    try {
      const merchant = await prismaAdminRepo.createMerchant({
        passwordHash,
        name,
        email,
        baseFee,
        perKmRate,
        feePayer: "MERCHANT", // prepaid only (AC 14.4)
      });
      res.status(201).json({ ok: true, merchant: { ...merchant, passwordHash: undefined } });
    } catch {
      res.status(400).json({ ok: false, messageAr: "البريد الإلكتروني مسجل لمتجر آخر" });
    }
    return;
  }

  res.status(201).json({ ok: true, merchant: { merchantId: nextId("merch"), name, email } });
});

adminRouter.patch("/merchants/:merchantId/approval", validate(adminSchemas.merchantApproval), async (req, res) => {
  const approve = Boolean(req.body?.approve);
  if (prismaAdminRepo) {
    await prismaAdminRepo.setMerchantApproval(req.params.merchantId, approve);
  }
  if (!approve) await pushSubscriptions().removeAccount("merchant", req.params.merchantId);
  res.json({ ok: true, approvalStatus: approve ? "APPROVED" : "REJECTED" });
});

adminRouter.patch("/merchants/:merchantId/settlement-mode", validate(adminSchemas.merchantSettlementMode), async (req, res) => {
  const mode = req.body.mode as "DELIVERY_ONLY";
  if (prismaAdminRepo && !(await prismaAdminRepo.setMerchantSettlementMode(req.params.merchantId, mode))) {
    res.status(404).json({ ok: false, messageAr: "المتجر غير موجود" });
    return;
  }
  res.json({ ok: true, mode });
});

adminRouter.patch("/merchants/:merchantId/active", validate(adminSchemas.merchantActive), async (req, res) => {
  const isActive = Boolean(req.body?.isActive);
  if (prismaAdminRepo) {
    await prismaAdminRepo.toggleMerchantActive(req.params.merchantId, isActive);
    if (isActive) await prismaAdminRepo.setMerchantApproval(req.params.merchantId, true);
  }
  if (!isActive) await pushSubscriptions().removeAccount("merchant", req.params.merchantId);
  res.json({ ok: true, isActive });
});

adminRouter.post("/finance/settle-cod", validate(adminSchemas.courierMoney), async (req, res) => {
  const courierId = String(req.body?.courierId ?? "");
  const amount = Number(req.body?.amount ?? 0);
  if (prismaAdminRepo) {
    await prismaAdminRepo.recordFinancialAction({
      actionType: "COD_SETTLEMENT_RECEIVED",
      targetEntityId: courierId,
      amount,
      note: `استلام وتصفير عهدة COD بقيمة ${amount} ₪`,
    });
  }
  res.json({ ok: true, messageAr: `تم استلام وتصفير عهدة COD (${amount} ₪) وتوثيقها في سجل التدقيق` });
});

async function payOut(
  res: Response,
  partyType: PartyType,
  partyId: string,
  body: { amount?: number; note?: string; receiptUrl?: string | null },
) {
  let storedReceipt: string | null = null;
  if (body.receiptUrl) {
    storedReceipt = prismaAdminRepo ? await storeImage(body.receiptUrl, "receipts") : body.receiptUrl;
  }
  const result = await ledger.record({
    partyType,
    partyId,
    amount: Number(body.amount ?? 0),
    note: String(body.note ?? "").trim(),
    receiptUrl: storedReceipt,
    recordedBy: String(res.locals.staff.fullName || res.locals.staff.email),
  });
  if (!result.ok) {
    res.status(409).json({
      ok: false,
      error: result.error,
      messageAr:
        result.error === "Busy"
          ? "جرت عملية أخرى على نفس الحساب، يرجى المحاولة مرة أخرى"
          : `المبلغ يجب أن يكون أكبر من صفر ولا يتجاوز المستحق (${result.balance} ₪)`,
    });
    return;
  }
  if (prismaAdminRepo) {
    await prismaAdminRepo.recordFinancialAction({
      actionType: partyType === "COURIER" ? "DRIVER_PAYOUT_APPROVED" : "MERCHANT_SETTLEMENT_COMPLETED",
      targetEntityId: partyId,
      amount: result.payout.amount,
      note: result.payout.note,
      actorId: res.locals.staff.staffId,
    });
  }
  if (partyType === "COURIER") {
    publishNotification({
      channel: "courier",
      targetId: partyId,
      eventType: "PAYOUT_SETTLED",
      titleAr: "تم تسديد مستحقاتك المالية",
      bodyAr: `تم تحويل مبلغ ${result.payout.amount} ₪ إلى حسابك${storedReceipt ? " وإرفاق إشعار التسديد في محفظتك" : ""}.`,
    });
  }
  res.json({
    ok: true,
    balanceAfter: result.balanceAfter,
    payout: result.payout,
    messageAr: `تم تسجيل دفعة بقيمة ${result.payout.amount} ₪، المتبقي ${result.balanceAfter} ₪`,
  });
}

adminRouter.patch("/couriers/:courierId/bank", validate(adminSchemas.courierBank), async (req, res) => {
  const courierId = req.params.courierId;
  const bankName = String(req.body?.bankName ?? "").trim();
  const bankAccountNumber = String(req.body?.bankAccountNumber ?? "").trim();
  const walletNumber = String(req.body?.walletNumber ?? "").trim();
  if (prismaAdminRepo) {
    await prismaAdminRepo.updateCourierBank(courierId, bankName, bankAccountNumber, walletNumber);
  } else {
    const c = couriers.find((x) => x.courierId === courierId) as
      | ((typeof couriers)[number] & { bankName?: string; bankAccountNumber?: string; walletNumber?: string })
      | undefined;
    if (c) {
      c.bankName = bankName;
      c.bankAccountNumber = bankAccountNumber;
      c.walletNumber = walletNumber;
    }
  }
  res.json({ ok: true, messageAr: "تم حفظ البيانات البنكية للمندوب" });
});

adminRouter.post("/finance/approve-payout", validate(adminSchemas.courierMoney), async (req, res) => {
  await payOut(res, "COURIER", String(req.body?.courierId ?? ""), req.body);
});

adminRouter.post("/finance/settle-merchant", validate(adminSchemas.merchantMoney), async (req, res) => {
  await payOut(res, "MERCHANT", String(req.body?.merchantId ?? ""), req.body);
});

adminRouter.get("/finance/payouts", validate(adminSchemas.payoutHistory), async (req, res) => {
  const partyType = req.query.partyType as PartyType;
  res.json({ ok: true, payouts: await ledger.list(partyType, String(req.query.partyId)) });
});

adminRouter.post("/orders/:orderId/resolve-issue", validate(adminSchemas.resolveIssue), async (req, res) => {
  const details = String(req.body?.details ?? "").trim();
  const retryOrder = Boolean(req.body?.retryOrder ?? true);
  if (!details) {
    res.status(400).json({ ok: false, messageAr: "يرجى إدخال تفاصيل العنوان أو الملاحظة" });
    return;
  }
  const courierChoice = req.body?.courier === "RELEASE" ? "RELEASE" : "SAME";
  if (
    prismaAdminRepo &&
    !(await prismaAdminRepo.resolveOrderIssue(req.params.orderId, details, retryOrder, courierChoice))
  ) {
    rejectState(res);
    return;
  }
  res.json({ ok: true, messageAr: "تم تحديث العنوان وإعادة جدولة الطرد للتوصيل" });
});

// A parcel for a customer outside the platform: staff enter it, one parcel at a time.
adminRouter.post("/orders/manual", validate(adminSchemas.manualOrder), async (req, res) => {
  const ports = await getLiveB2CPorts();
  // Staff can always enter an order, even while customer intake is paused.
  const staffPorts = {
    ...ports,
    operations: {
      async isAcceptingOrders() {
        return { accepting: true, pauseMessageAr: "", pauseMessageEn: "" };
      },
    },
  };
  const input = {
    sender: req.body.sender,
    recipient: req.body.recipient,
    parcelBrief: String(req.body.parcelBrief),
    serviceType: req.body.serviceType as "STANDARD" | "EXPRESS",
    scheduleType: "IMMEDIATE" as const,
    customerId: null,
  };
  const quoted = await quoteB2COrder(staffPorts, input);
  if (!quoted.ok) {
    res.status(400).json(quoted);
    return;
  }
  const override = req.body.feeAmount as number | undefined;
  const feeAmount = override !== undefined ? override : quoted.quote.feeAmount;
  const now = ports.clock.now();
  const order: B2COrder = {
    orderId: ports.ids.nextId("ord"),
    trackingNumber: ports.ids.nextTrackingNumber(),
    customerId: null,
    isGuest: true,
    sender: input.sender,
    recipient: input.recipient,
    parcelBrief: input.parcelBrief.trim(),
    serviceType: input.serviceType,
    scheduleType: "IMMEDIATE",
    scheduledAt: null,
    quote: { ...quoted.quote, feeAmount },
    status: "AWAITING_COURIER_ASSIGNMENT",
    assignedCourierName: null,
    receipt: null,
    timeline: [
      { status: "CREATED", occurredAt: now },
      { status: "AWAITING_COURIER_ASSIGNMENT", occurredAt: now, note: "أنشأه موظف" },
    ],
    createdAt: now,
  };
  await ports.orders.save(order);
  if (prismaAdminRepo) await prismaAdminRepo.markManualOrder(order.orderId, String(req.body.note ?? ""));
  res.status(201).json({
    ok: true,
    messageAr: `تم إنشاء الطلب ${order.trackingNumber} وهو جاهز لتعيين مندوب`,
    order: { orderId: order.orderId, trackingNumber: order.trackingNumber, feeAmount },
  });
});

// Documents the way back of any parcel already on the system (Ops picks it by tracking number).
adminRouter.post("/orders/return-tracking", validate(adminSchemas.returnTracking), async (req, res) => {
  if (!prismaAdminRepo) {
    res.status(503).json({ ok: false, messageAr: "توثيق المرتجعات يتطلب الاتصال بقاعدة البيانات" });
    return;
  }
  const trackingNumber = String(req.body.trackingNumber).trim();
  const stage = req.body.stage as "RETURN_STARTED" | "IN_TRANSIT" | "RETURNED";
  const note = String(req.body.note ?? "").trim();
  const out = await prismaAdminRepo.setReturnStage(trackingNumber, stage, note);
  if (!out.ok) {
    res.status(out.error === "NotFound" ? 404 : 409).json({
      ok: false,
      messageAr:
        out.error === "NotFound" ? "لا يوجد طلب بهذا الرقم" : "هذه المرحلة مسجلة مسبقاً أو أقدم من المرحلة الحالية",
    });
    return;
  }
  await notifyOrderCustomer({
    orderId: out.orderId,
    trackingNumber,
    eventType: "RETURN_UPDATED",
    titleAr: "تحديث على الطرد المرتجع",
    bodyAr:
      stage === "RETURNED"
        ? `تم تسليم الطرد ${trackingNumber} المرتجع إلى المُرسِل / المتجر.`
        : stage === "IN_TRANSIT"
          ? `الطرد ${trackingNumber} المرتجع في طريقه إلى المُرسِل / المتجر.`
          : `بدأ إرجاع الطرد ${trackingNumber}.`,
  });
  res.json({ ok: true, messageAr: "تم توثيق حالة المرتجع" });
});

adminRouter.post("/orders/:orderId/return-charge", validate(adminSchemas.returnCharge), async (req, res) => {
  const amount = Number(req.body.amount);
  const result = prismaAdminRepo ? await prismaAdminRepo.setReturnCharge(req.params.orderId, amount) : null;
  if (!result) {
    res.status(409).json({
      ok: false,
      messageAr: "تعذر طلب المبلغ: يجب أن يكون الطلب مرتجعاً ولم يُدفع، وبلا إشعار دفع قيد المراجعة ولا استرجاع",
    });
    return;
  }
  await auditPort.append({
    entryId: nextId("aud"),
    actorId: res.locals.staff.staffId,
    actionType: "RETURN_CHARGE_REQUESTED",
    targetEntityId: req.params.orderId,
    beforeState: {},
    afterState: { amount },
    occurredAt: new Date(),
  });
  if (result.merchantId) {
    publishNotification({
      channel: "merchant",
      targetId: result.merchantId,
      eventType: "RETURN_CHARGE_REQUESTED",
      titleAr: "مبلغ مطلوب عن طرد مرتجع",
      bodyAr: `طُلب منك ${amount} ₪ عن المرتجع ${result.trackingNumber}. ارفع إشعار التحويل من طلباتك لتعتمده المالية.`,
      orderId: req.params.orderId,
    });
  }
  res.json({ ok: true, messageAr: `تم طلب ${amount} ₪ من المتجر عن المرتجع ${result.trackingNumber}` });
});

adminRouter.post("/orders/:orderId/return-courier-fee", validate(adminSchemas.returnCourierFee), async (req, res) => {
  const result = prismaAdminRepo ? await prismaAdminRepo.setCourierReturnFee(req.params.orderId, req.body.courierFee) : null;
  if (!result) {
    res.status(409).json({ ok: false, messageAr: "تعذر تعديل الأجرة: الطلب ليس مرتجعاً أو لا يحمل مندوباً" });
    return;
  }
  await auditPort.append({
    entryId: nextId("aud"),
    actorId: res.locals.staff.staffId,
    actionType: "RETURN_COURIER_FEE",
    targetEntityId: req.params.orderId,
    beforeState: { courierFee: result.before },
    afterState: { courierId: result.courierId, courierFee: req.body.courierFee },
    occurredAt: new Date(),
  });
  publishNotification({
    channel: "courier",
    targetId: result.courierId,
    eventType: "RETURN_FEE_SET",
    titleAr: "أجرة المرتجع",
    bodyAr: `حُددت أجرتك عن المرتجع ${result.trackingNumber}: ${req.body.courierFee} ₪، وأُضيفت إلى محفظتك.`,
    orderId: req.params.orderId,
  });
  res.json({ ok: true, messageAr: `تم تعديل أجرة المندوب عن المرتجع ${result.trackingNumber} إلى ${req.body.courierFee} ₪` });
});

adminRouter.post("/orders/:orderId/return-to-sender", validate(adminSchemas.returnToSender), async (req, res) => {
  const deduction = typeof req.body?.deduction === "number" ? req.body.deduction : undefined;
  const courierFee = typeof req.body?.courierFee === "number" ? req.body.courierFee : undefined;
  const result = prismaAdminRepo ? await prismaAdminRepo.markReturnedToSender(req.params.orderId, deduction, courierFee) : null;
  if (prismaAdminRepo && !result) {
    rejectState(res);
    return;
  }
  let messageAr = "تم توثيق إعادة الطرد المرتجع إلى المُرسِل / المتجر";
  if (result && result.courierId && result.courierFee !== null) {
    await auditPort.append({
      entryId: nextId("aud"),
      actorId: res.locals.staff.staffId,
      actionType: "RETURN_COURIER_FEE",
      targetEntityId: req.params.orderId,
      beforeState: {},
      afterState: { courierId: result.courierId, courierFee: result.courierFee },
      occurredAt: new Date(),
    });
    messageAr += ` — أجرة المندوب عن المرتجع ${result.courierFee} ₪`;
  }
  if (result && result.paid > 0 && deduction !== undefined) {
    await auditPort.append({
      entryId: nextId("aud"),
      actorId: res.locals.staff.staffId,
      actionType: "RETURN_SETTLED",
      targetEntityId: req.params.orderId,
      beforeState: { paid: result.paid },
      afterState: { kept: result.kept, refund: result.refund },
      occurredAt: new Date(),
    });
    await notifyOrderCustomer({
      eventType: "RETURN_UPDATED",
      titleAr: "إرجاع طردك",
      bodyAr: `أُعيد الطرد (${result.trackingNumber}). المالية تراجع الاسترجاع وسيصلك القرار النهائي قريباً.`,
      orderId: req.params.orderId,
    });
    messageAr = `تم توثيق إعادة الطرد. اقتراحك: خصم ${result.kept} ₪ وإرجاع ${result.refund} ₪ — القرار النهائي للمالية`;
  }
  res.json({ ok: true, messageAr, ...(result ? { paid: result.paid, kept: result.kept, refund: result.refund } : {}) });
});

const STAGE_MESSAGES: Record<StaffStage, string> = {
  PARCEL_PICKED_UP: "استلمت الطرد من المُرسِل.",
  OUT_FOR_DELIVERY: "استلمت الطرد.",
  DELIVERED: "تم تسليم الطرد للمستلم.",
  DELIVERY_FAILED: "تعذر تسليم طردك — ستتواصل معك العمليات.",
};

// For a courier without a connection: staff record where the parcel is (Story 26).
adminRouter.post("/orders/:orderId/stage", validate(adminSchemas.orderStage), async (req, res) => {
  const { orderId } = req.params;
  const stage = req.body.stage as StaffStage;
  const reason = typeof req.body.note === "string" ? req.body.note.trim() : "";
  if (stage === "DELIVERY_FAILED" && !reason) {
    res.status(400).json({ ok: false, messageAr: "يرجى كتابة سبب تعذر التسليم" });
    return;
  }
  const note = reason || "تم تحديث المرحلة من العمليات";

  let from: string;
  let courierId: string | null = null;
  if (prismaAdminRepo) {
    const applied = await prismaAdminRepo.setStage(orderId, stage, note);
    if (!applied) {
      rejectState(res);
      return;
    }
    ({ from, courierId } = applied);
  } else {
    const order = [...b2cOrders, ...b2bOrders].find((o) => o.orderId === orderId);
    if (!order || !canSetStage(order.status, stage)) {
      rejectState(res);
      return;
    }
    from = order.status;
    Object.assign(order, { status: stage });
    (order as { timeline?: Array<{ status: string; occurredAt: Date }> }).timeline?.push({
      status: stage,
      occurredAt: new Date(),
    });
  }

  await auditPort.append({
    entryId: nextId("aud"),
    actorId: res.locals.staff.staffId,
    actionType: "ORDER_STAGE_SET",
    targetEntityId: orderId,
    beforeState: { status: from },
    afterState: { status: stage, note },
    occurredAt: new Date(),
  });
  if (courierId) {
    publishNotification({
      channel: "courier",
      targetId: courierId,
      eventType: "DELIVERY_STAGE_UPDATED",
      titleAr: "حدّثت العمليات مرحلة الطرد",
      bodyAr: "تم تحديث مرحلة أحد طرودك من العمليات.",
      orderId,
    });
  }
  // "Out for delivery" is not a customer stage; the other stages are told as the courier would have.
  if (stage !== "OUT_FOR_DELIVERY") {
    await notifyOrderCustomer({
      eventType: stage === "DELIVERY_FAILED" ? "DELIVERY_FAILED" : "DELIVERY_STAGE_UPDATED",
      titleAr: "تحديث حالة طردك",
      bodyAr: STAGE_MESSAGES[stage],
      orderId,
    }, { skipWhenSortingStage: stage === "PARCEL_PICKED_UP" ? ["SORTED_FOR_DELIVERY"] : [] });
  }
  res.json({ ok: true, status: stage, messageAr: "تم تحديث مرحلة الطرد وإشعار الزبون" });
});

// For a courier without a connection: staff confirm the courier accepted, so the customer sees "on the way".
adminRouter.post("/orders/:orderId/courier-accepted", validate(adminSchemas.orderOnly), async (req, res) => {
  const { orderId } = req.params;
  const applied = prismaAdminRepo ? await prismaAdminRepo.acceptOnBehalfOfCourier(orderId) : null;
  if (!applied) {
    rejectState(res);
    return;
  }
  await auditPort.append({
    entryId: nextId("aud"),
    actorId: res.locals.staff.staffId,
    actionType: "COURIER_ACCEPT_ON_BEHALF",
    targetEntityId: orderId,
    beforeState: { courierAccept: "PENDING" },
    afterState: { courierAccept: "ACCEPTED" },
    occurredAt: new Date(),
  });
  publishNotification({
    channel: "courier",
    targetId: applied.courierId,
    eventType: "DELIVERY_STAGE_UPDATED",
    titleAr: "حدّثت العمليات حالة الطرد",
    bodyAr: "سجّلت العمليات قبولك للطرد.",
    orderId,
  });
  await notifyOrderCustomer({
    eventType: "DELIVERY_STAGE_UPDATED",
    titleAr: "تحديث حالة طردك",
    bodyAr: "المندوب في الطريق إليك.",
    orderId,
  }, { skipWhenSortingStage: ["PICKUP_FOR_SORTING"] });
  res.json({ ok: true, messageAr: "تم تسجيل قبول المندوب وإشعار الزبون" });
});

adminRouter.patch("/orders/:orderId/address", validate(adminSchemas.updateOrderAddress), async (req, res) => {
  const { orderId } = req.params;
  const body = req.body as {
    pickupArea?: string;
    pickupDetails?: string;
    deliveryArea?: string;
    deliveryDetails?: string;
    feeOverride?: number | null;
  };
  if (
    body.pickupArea === undefined &&
    body.pickupDetails === undefined &&
    body.deliveryArea === undefined &&
    body.deliveryDetails === undefined &&
    body.feeOverride === undefined
  ) {
    res.status(400).json({ ok: false, messageAr: "يرجى تحديد حقل واحد على الأقل للتعديل" });
    return;
  }

  let courierId: string | null = null;
  let previous: { fromArea: string; toArea: string; feeAmount: number };
  let updated: { fromArea: string; toArea: string; feeAmount: number; distanceKm: number };

  if (prismaAdminRepo) {
    const result = await prismaAdminRepo.updateOrderAddressAndFee(orderId, body);
    if (!result.ok) {
      res.status(result.error === "NotFound" ? 404 : 409).json({
        ok: false,
        messageAr:
          result.error === "NotFound"
            ? "الطلب غير موجود"
            : "لا يمكن تعديل عنوان أو تسعير طلب منتهٍ",
      });
      return;
    }
    courierId = result.courierId;
    previous = result.previous;
    updated = result.updated;
  } else {
    const b2c = b2cOrders.find((o) => o.orderId === orderId);
    const b2b = b2c ? undefined : b2bOrders.find((o) => o.orderId === orderId);
    const order = b2c ?? b2b;
    if (!order) {
      res.status(404).json({ ok: false, messageAr: "الطلب غير موجود" });
      return;
    }
    if (["DELIVERED", "RETURNED_TO_SENDER", "CANCELLED"].includes(order.status)) {
      res.status(409).json({ ok: false, messageAr: "لا يمكن تعديل عنوان أو تسعير طلب منتهٍ" });
      return;
    }

    const senderAddr = b2c ? b2c.sender.address : b2b!.pickupAddress;
    const recipientAddr = order.recipient.address;
    const prevFromArea = senderAddr.area;
    const prevToArea = recipientAddr.area;
    const prevFee = b2c ? b2c.quote.feeAmount : b2b!.feeAmount;

    const newFromArea = body.pickupArea?.trim() || prevFromArea;
    const newToArea = body.deliveryArea?.trim() || prevToArea;
    const fromZoneRow = serviceZones.find((z) => z.name === newFromArea);
    const toZoneRow = serviceZones.find((z) => z.name === newToArea);

    senderAddr.area = newFromArea;
    senderAddr.neighborhood = newFromArea;
    if (fromZoneRow) senderAddr.governorate = fromZoneRow.governorate;
    if (body.pickupDetails !== undefined) senderAddr.details = body.pickupDetails.trim();

    recipientAddr.area = newToArea;
    recipientAddr.neighborhood = newToArea;
    if (toZoneRow) recipientAddr.governorate = toZoneRow.governorate;
    if (body.deliveryDetails !== undefined) recipientAddr.details = body.deliveryDetails.trim();

    const serviceType = b2c ? b2c.serviceType : b2b!.serviceType;
    const zoneFee = resolveZoneFee(serviceZones, zonePairRules, newFromArea, newToArea, serviceType);
    const newFee =
      typeof body.feeOverride === "number" && body.feeOverride > 0
        ? body.feeOverride
        : zoneFee !== null
          ? zoneFee
          : prevFee;
    const pairDistanceKm = resolveZoneDistance(zonePairRules, newFromArea, newToArea);
    const nextDistanceKm = pairDistanceKm ?? (b2c ? b2c.quote.distanceKm : 0);

    if (b2c) {
      b2c.quote.feeAmount = newFee;
      b2c.quote.distanceKm = nextDistanceKm;
      if (zoneFee !== null && (body.feeOverride === undefined || body.feeOverride === null)) {
        b2c.quote.fixedZonePricing = true;
      }
    } else if (b2b) {
      b2b.feeAmount = newFee;
    }
    const courierName = b2c ? b2c.assignedCourierName : (b2b!.assignedCourier?.name ?? null);
    courierId = courierName ? (couriers.find((c) => c.name === courierName)?.courierId ?? null) : null;
    previous = { fromArea: prevFromArea, toArea: prevToArea, feeAmount: prevFee };
    updated = { fromArea: newFromArea, toArea: newToArea, feeAmount: newFee, distanceKm: nextDistanceKm };
  }

  await auditPort.append({
    entryId: nextId("aud"),
    actorId: res.locals.staff.staffId,
    actionType: "ORDER_ADDRESS_REPRICED",
    targetEntityId: orderId,
    beforeState: previous,
    afterState: updated,
    occurredAt: new Date(),
  });
  if (courierId) {
    publishNotification({
      channel: "courier",
      targetId: courierId,
      eventType: "DELIVERY_STAGE_UPDATED",
      titleAr: "تم تعديل عنوان أو تسعير طلب",
      bodyAr: `المسار الجديد (${updated.fromArea} ← ${updated.toArea}) — الرسوم: ${updated.feeAmount} ₪`,
      orderId,
    });
  }
  await notifyOrderCustomer({
    eventType: "DELIVERY_STAGE_UPDATED",
    titleAr: "تم تحديث عنوان وتسعير طلبك",
    bodyAr: `تم تعديل مسار التوصيل إلى (${updated.fromArea} ← ${updated.toArea}) وتحديث الرسوم إلى ${updated.feeAmount} ₪.`,
    orderId,
  });
  res.json({ ok: true, orderId, previous, updated, messageAr: "تم تحديث العنوان وإعادة احتساب السعر بنجاح" });
});

adminRouter.post(
  "/orders/:orderId/courier-reject-decision",
  validate(adminSchemas.courierRejectDecision),
  async (req, res) => {
    const { orderId } = req.params;
    const decision = req.body.decision === "REJECTED" ? "REJECTED" : "APPROVED";
    const note = typeof req.body.note === "string" ? req.body.note.trim() : undefined;

    let courierId: string | null = null;
    let trackingNumber = orderId;
    let backTo: "SORTING" | "PICKUP" | null = null;

    if (prismaAdminRepo) {
      const out = await prismaAdminRepo.decideCourierReject(orderId, decision, note);
      if (!out.ok) {
        res.status(409).json({ ok: false, messageAr: "لا يوجد طلب رفض معلق لهذا الطلب" });
        return;
      }
      courierId = out.courierId;
      trackingNumber = out.trackingNumber;
      backTo = out.backTo;
    } else {
      const memOrder = b2cOrders.find((o) => o.orderId === orderId) as
        | ((typeof b2cOrders)[number] & { courierAccept?: string; failureReason?: string | null })
        | undefined;
      if (!memOrder || memOrder.courierAccept !== "REJECT_PENDING") {
        res.status(409).json({ ok: false, messageAr: "لا يوجد طلب رفض معلق لهذا الطلب" });
        return;
      }
      trackingNumber = memOrder.trackingNumber;
      const prevCourier = memOrder.assignedCourierName
        ? couriers.find((c) => c.name === memOrder.assignedCourierName)
        : undefined;
      courierId = prevCourier?.courierId ?? null;
      if (decision === "APPROVED") {
        memOrder.assignedCourierName = null;
        memOrder.status = "AWAITING_COURIER_ASSIGNMENT";
        memOrder.courierAccept = "NONE";
        memOrder.failureReason = null;
        const idx = courierOrders.findIndex((co) => co.orderId === orderId);
        if (idx >= 0) courierOrders.splice(idx, 1);
      } else {
        memOrder.courierAccept = "PENDING";
        memOrder.failureReason = null;
      }
    }

    await auditPort.append({
      entryId: nextId("aud"),
      actorId: res.locals.staff.staffId,
      actionType: decision === "APPROVED" ? "COURIER_REJECT_APPROVED" : "COURIER_REJECT_DENIED",
      targetEntityId: orderId,
      beforeState: { courierAccept: "REJECT_PENDING" },
      afterState: { decision, note },
      occurredAt: new Date(),
    });

    if (courierId) {
      publishNotification({
        channel: "courier",
        targetId: courierId,
        eventType: decision === "APPROVED" ? "COURIER_REJECT_APPROVED" : "COURIER_REJECT_DENIED",
        titleAr:
          decision === "APPROVED"
            ? `تم إلغاء إسناد الطلب (${trackingNumber})`
            : `تم رفض اعتذارك عن الطلب (${trackingNumber})`,
        bodyAr:
          decision === "APPROVED"
            ? "وافقت الإدارة على طلب الرفض، وتم إلغاء الطلب من قائمتك لإعادة إسناده."
            : "رفضت الإدارة طلب الاعتذار — يرجى متابعة تنفيذ الطلب.",
        orderId,
        trackingNumber,
      });
    }

    res.json({
      ok: true,
      decision,
      messageAr:
        decision === "APPROVED"
          ? backTo === "SORTING"
            ? "تمت الموافقة على رفض المندوب — رجع الطلب لقسم الفرز، حدّد له مندوب توصيل جديداً من هناك"
            : backTo === "PICKUP"
              ? "تمت الموافقة على رفض المندوب — رجع الطلب لقسم الفرز (الخطوة 1)، حدّد له مندوب استلام جديداً"
              : "تمت الموافقة على رفض المندوب — يمكنك الآن إسناده لمندوب جديد أو إرساله للجميع"
          : "تم رفض اعتذار المندوب وإبقاء الطلب مسنداً إليه",
    });
  },
);

adminRouter.post("/sorting", validate(adminSchemas.sortingStage), async (req, res) => {
  const { orderIds, stage, courierId, hubName, driverFee, sortingAddress, batchId, useCommission, notify, batchCount } = req.body as {
    orderIds: string[];
    stage: "PICKUP_FOR_SORTING" | "IN_SORTING_CENTER" | "SORTED_FOR_DELIVERY";
    courierId?: string;
    hubName?: string;
    driverFee?: number;
    useCommission?: boolean;
    sortingAddress?: string;
    batchId?: string;
    notify?: boolean;
    batchCount?: number;
  };
  if (stage === "SORTED_FOR_DELIVERY" && !courierId) {
    res.status(400).json({ ok: false, messageAr: "يرجى اختيار مندوب التوصيل لإسناد طلبات الفرز" });
    return;
  }

  // The courier who carries the parcel to the sorting point is paid for that leg: Operations either types
  // the fee or explicitly chooses the saved commission share, it is never left to chance.
  if (stage === "PICKUP_FOR_SORTING" && courierId && !useCommission && !(typeof driverFee === "number" && driverFee > 0)) {
    res.status(400).json({ ok: false, messageAr: "حدد أجرة مندوب الاستلام (أكبر من صفر) أو اعتمد نسبة العمولة قبل الإسناد" });
    return;
  }

  if (useCommission && courierId && (await currentConfig()).driverCommissionPct === null) {
    res.status(409).json({ ok: false, messageAr: "نسبة عمولة السائق غير محددة. حدّدها من الإعدادات › التعرفة والعمولة أو اكتب أجرة للطلب" });
    return;
  }

  let updatedIds: string[] = [];
  let merchantIds: string[] = [];
  if (prismaAdminRepo) {
    const out = await prismaAdminRepo.updateSortingStage(orderIds, stage, courierId, hubName, driverFee, sortingAddress, batchId, useCommission);
    updatedIds = out.updatedIds;
    merchantIds = out.merchantIds;
  } else {
    const courier = courierId ? couriers.find((c) => c.courierId === courierId) : undefined;
    for (const id of orderIds) {
      // Standard orders of stores and of customers follow the same sorting route.
      const ord = [...b2bOrders, ...b2cOrders].find((o) => o.orderId === id) as
        | ((typeof b2bOrders)[number] & { sortingStage?: string | null; sortingHub?: string | null })
        | undefined;
      if (!ord || ord.serviceType !== "STANDARD") continue;
      ord.sortingStage = stage;
      if (hubName?.trim()) ord.sortingHub = hubName.trim();
      const savedAddress = sortingAddress?.trim() || sortingHubs.find((h) => h.name === hubName?.trim())?.address.trim();
      if (hubName?.trim() || savedAddress) (ord as { sortingAddress?: string }).sortingAddress = savedAddress ?? "";
      if (courierId && typeof driverFee === "number") (ord as { driverFee?: number }).driverFee = driverFee;
      if (stage === "SORTED_FOR_DELIVERY" && courier) {
        ord.status = "COURIER_ASSIGNED";
        ord.assignedCourier = { name: courier.name, phone: courier.phone };
      } else {
        ord.status = "AWAITING_COURIER_ASSIGNMENT";
        if (stage === "IN_SORTING_CENTER") ord.assignedCourier = null;
      }
      updatedIds.push(ord.orderId);
      if (ord.merchantId && !merchantIds.includes(ord.merchantId)) {
        merchantIds.push(ord.merchantId);
      }
    }
  }

  if (updatedIds.length === 0) {
    res.status(409).json({
      ok: false,
      messageAr: "لم يتم تحديث أي طلب (تأكد أن الطلبات عادية من المتجر وليست توصيل سريع)",
    });
    return;
  }

  await auditPort.append({
    entryId: nextId("aud"),
    actorId: res.locals.staff.staffId,
    actionType: "B2B_SORTING_STAGE",
    targetEntityId: updatedIds[0],
    beforeState: { count: updatedIds.length },
    afterState: { stage, hubName: hubName ?? null, courierId: courierId ?? null, driverFee: driverFee ?? null, sortingAddress: sortingAddress ?? null, orderIds: updatedIds },
    occurredAt: new Date(),
  });

  if (courierId && notify !== false) {
    // One alert per batch: its count covers every request sent together for this courier.
    const total = batchCount ?? updatedIds.length;
    const feeNote = total === updatedIds.length && typeof driverFee === "number" ? ` أجرتك: ${driverFee} ₪ للطلب.` : "";
    publishNotification({
      channel: "courier",
      targetId: courierId,
      eventType: "PARCEL_ASSIGNED",
      titleAr:
        stage === "PICKUP_FOR_SORTING"
          ? `استلام ${total} طلب من المرسل للفرز${hubName ? ` (${hubName})` : ""}`
          : `إسناد ${total} طلب للتوصيل من الفرز${hubName ? ` (${hubName})` : ""}`,
      bodyAr:
        stage === "PICKUP_FOR_SORTING"
          ? `يرجى استلام ${total} طلب من المرسل (متجر أو زبون) وإيصالها إلى نقطة الفرز${hubName ? ` (${hubName})` : ""}.${feeNote}`
          : `تم فرز ${total} طلب وإسنادها إليك للتوصيل للمستلمين.${feeNote}`,
      orderId: updatedIds[0],
    });
  }

  for (const merchantId of merchantIds) {
    publishNotification({
      channel: "merchant",
      targetId: merchantId,
      eventType: "ORDER_SORTING_UPDATED",
      titleAr: "تحديث مرحلة الفرز لطلباتك",
      bodyAr:
        stage === "PICKUP_FOR_SORTING"
          ? `تم توجيه ${updatedIds.length} طلب للاستلام من متجرك إلى نقطة الفرز${hubName ? ` (${hubName})` : ""}.`
          : stage === "IN_SORTING_CENTER"
            ? `وصلت ${updatedIds.length} طلب إلى نقطة الفرز${hubName ? ` (${hubName})` : ""} وجاري فرزها حسب المنطقة.`
            : `تم فرز ${updatedIds.length} طلب وإسنادها لمندوب التوصيل.`,
    });
  }

  // Customers who sent a standard parcel follow the same route as stores, so they hear about each step too.
  for (const orderId of updatedIds) {
    await notifyOrderCustomer(
      {
        eventType: "ORDER_SORTING_UPDATED",
        titleAr: "تحديث طردك",
        bodyAr:
          stage === "PICKUP_FOR_SORTING"
            ? `سيصل مندوب لاستلام طردك وإيصاله إلى نقطة الفرز${hubName ? ` (${hubName})` : ""}.`
            : stage === "IN_SORTING_CENTER"
              ? `وصل طردك إلى نقطة الفرز${hubName ? ` (${hubName})` : ""} وجاري فرزه.`
              : "تم فرز طردك وإسناده لمندوب التوصيل.",
        orderId,
      },
      { customerOnly: true },
    );
  }

  res.json({
    ok: true,
    updatedIds,
    stage,
    hubName: hubName ?? null,
    messageAr:
      stage === "PICKUP_FOR_SORTING"
        ? `تم تحويل ${updatedIds.length} طلب لمرحلة الاستلام إلى الفرز${hubName ? ` (${hubName})` : ""}`
        : stage === "IN_SORTING_CENTER"
          ? `تم استلام ${updatedIds.length} طلب في نقطة الفرز${hubName ? ` (${hubName})` : ""}`
          : `تم فرز وإسناد ${updatedIds.length} طلب لمندوب التوصيل`,
  });
});

adminRouter.post("/sorting-hubs", validate(adminSchemas.createSortingHub), async (req, res) => {
  const name = String(req.body?.name ?? "").trim();
  const governorate = (req.body?.governorate ?? "GAZA") as
    | "GAZA"
    | "NORTH_GAZA"
    | "MIDDLE_AREA"
    | "KHAN_YUNIS"
    | "RAFAH";
  const address = String(req.body?.address ?? "").trim();
  const phone = String(req.body?.phone ?? "").trim();
  const contactName = String(req.body?.contactName ?? "").trim();
  if (!name) {
    res.status(400).json({ ok: false, messageAr: "يرجى كتابة اسم نقطة الفرز" });
    return;
  }
  if (prismaAdminRepo) {
    const hub = await prismaAdminRepo.createSortingHub(name, governorate, address, phone, contactName);
    res.status(201).json({ ok: true, hub });
    return;
  }
  const existing = sortingHubs.find((h) => h.name === name);
  if (existing) {
    Object.assign(existing, { governorate, address, phone, contactName, isActive: true });
    res.status(201).json({ ok: true, hub: existing });
    return;
  }
  const hub = { id: nextId("hub"), name, governorate, address, phone, contactName, isActive: true };
  sortingHubs.push(hub);
  res.status(201).json({ ok: true, hub });
});

adminRouter.patch("/sorting-hubs/:hubId", validate(adminSchemas.updateSortingHub), async (req, res) => {
  const body = req.body as { governorate?: (typeof sortingHubs)[number]["governorate"]; address?: string; phone?: string; contactName?: string };
  const data = {
    ...(body.governorate ? { governorate: body.governorate } : {}),
    ...(body.address !== undefined ? { address: body.address.trim() } : {}),
    ...(body.phone !== undefined ? { phone: body.phone.trim() } : {}),
    ...(body.contactName !== undefined ? { contactName: body.contactName.trim() } : {}),
  };
  const hub = prismaAdminRepo
    ? await prismaAdminRepo.updateSortingHub(req.params.hubId, data)
    : (() => {
        const found = sortingHubs.find((h) => h.id === req.params.hubId);
        if (found) Object.assign(found, data);
        return found ?? null;
      })();
  if (!hub) {
    res.status(404).json({ ok: false, messageAr: "نقطة الفرز غير موجودة" });
    return;
  }
  res.json({ ok: true, hub });
});

adminRouter.delete("/sorting-hubs/:hubId", validate(adminSchemas.deleteSortingHub), async (req, res) => {
  if (prismaAdminRepo) {
    await prismaAdminRepo.deleteSortingHub(req.params.hubId);
  } else {
    const idx = sortingHubs.findIndex((h) => h.id === req.params.hubId);
    if (idx >= 0) sortingHubs.splice(idx, 1);
  }
  res.json({ ok: true });
});

/** Operations set the delivery fee of a store order; the store pays it later, not at order time. */
adminRouter.post("/orders/:orderId/delivery-fee", validate(adminSchemas.deliveryFee), async (req, res) => {
  const orderId = req.params.orderId;
  const feeAmount = Math.round(Number(req.body.feeAmount) * 100) / 100;
  if (!(feeAmount > 0)) {
    res.status(400).json({ ok: false, messageAr: "أدخل سعر توصيل أكبر من صفر" });
    return;
  }
  let merchantId: string | null = null;
  let trackingNumber = orderId;
  if (prismaAdminRepo) {
    const out = await prismaAdminRepo.setDeliveryFee(orderId, feeAmount);
    if (!out) {
      res.status(409).json({ ok: false, messageAr: "لا يمكن تحديد سعر هذا الطلب (ليس طلب متجر مفتوحًا)" });
      return;
    }
    merchantId = out.merchantId;
    trackingNumber = out.trackingNumber;
  } else {
    const order = b2bOrders.find((o) => o.orderId === orderId);
    if (!order) {
      res.status(409).json({ ok: false, messageAr: "لا يمكن تحديد سعر هذا الطلب (ليس طلب متجر مفتوحًا)" });
      return;
    }
    order.feeAmount = feeAmount;
    merchantId = order.merchantId ?? null;
    trackingNumber = order.trackingNumber;
  }
  await auditPort.append({
    entryId: nextId("aud"),
    actorId: res.locals.staff.staffId,
    actionType: "ORDER_FEE_SET",
    targetEntityId: orderId,
    beforeState: {},
    afterState: { feeAmount },
    occurredAt: new Date(),
  });
  if (merchantId) {
    publishNotification({
      channel: "merchant",
      targetId: merchantId,
      eventType: "DELIVERY_FEE_SET",
      titleAr: "تم تحديد سعر التوصيل",
      bodyAr: `سعر توصيل الطلب ${trackingNumber}: ${feeAmount} ₪ (يُحاسَب على المتجر).`,
      orderId,
      trackingNumber,
    });
  }
  res.json({ ok: true, feeAmount, messageAr: "تم تحديد سعر التوصيل على المتجر" });
});

adminRouter.post("/orders/:orderId/ops-decision", validate(adminSchemas.opsDecision), async (req, res) => {
  const decision = req.body?.decision === "REJECTED" ? "REJECTED" : "APPROVED";
  const note = typeof req.body?.note === "string" ? req.body.note.trim() : undefined;
  if (decision === "APPROVED") {
    const unpriced = prismaAdminRepo
      ? await prismaAdminRepo.needsDeliveryFee(req.params.orderId)
      : (b2bOrders.find((o) => o.orderId === req.params.orderId)?.feeAmount ?? 1) <= 0;
    if (unpriced) {
      res.status(409).json({ ok: false, messageAr: "حدّد سعر التوصيل على المتجر أولًا ثم وافق على الطلب" });
      return;
    }
    const unpaid = prismaAdminRepo
      ? await prismaAdminRepo.hasUnconfirmedPayment(req.params.orderId)
      : paymentBlocksDispatch(memoryReceipt(req.params.orderId));
    if (unpaid) {
      rejectUnpaid(res);
      return;
    }
  }
  const assignedCourier =
    decision === "REJECTED" && prismaAdminRepo ? await prismaAdminRepo.orderCourierId(req.params.orderId) : null;
  if (prismaAdminRepo && !(await prismaAdminRepo.setOpsDecision(req.params.orderId, decision, note, req.body?.etaMinutes))) {
    rejectState(res);
    return;
  }
  if (assignedCourier) {
    publishNotification({
      channel: "courier",
      targetId: assignedCourier,
      eventType: "ORDER_CANCELLED",
      titleAr: "تم إلغاء العملية",
      bodyAr: await courierCancelBody(req.params.orderId),
      orderId: req.params.orderId,
    });
  }
  await notifyOrderCustomer({
    eventType: decision === "APPROVED" ? "OPS_APPROVED" : "OPS_REJECTED",
    titleAr: decision === "APPROVED" ? "تمت الموافقة على طلبك" : "تم رفض طلبك",
    bodyAr:
      decision === "APPROVED"
        ? "وافقت العمليات على طردك وتم اعتماد السعر ومراحل التوصيل."
        : `نعتذر، تم رفض الطلب: ${note || "يرجى مراجعة التفاصيل"}`,
    orderId: req.params.orderId,
  });
  res.json({
    ok: true,
    decision,
    messageAr:
      decision === "APPROVED"
        ? "تمت الموافقة على الطلب وإظهار السعر والمراحل للزبون"
        : "تم رفض الطلب وإشعار الزبون",
  });
});

adminRouter.get("/orders/:orderId/receipt", validate(adminSchemas.orderOnly), async (req, res) => {
  const { orderId } = req.params;
  const receiptUrl = prismaAdminRepo
    ? await prismaAdminRepo.getReceiptImage(orderId)
    : ((b2cOrders.find((o) => o.orderId === orderId) ?? b2bOrders.find((o) => o.orderId === orderId))
        ?.receipt?.receiptUrl ?? null);
  res.json({ ok: true, receiptUrl });
});

adminRouter.get("/discounts", validate(), async (_req, res) => {
  res.json({ ok: true, discounts: await discountRepository.list() });
});

adminRouter.post("/discounts", validate(adminSchemas.createDiscount), async (req, res) => {
  const b = req.body as {
    code: string;
    kind: "PERCENT" | "FIXED";
    value: number;
    maxDiscount?: number | null;
    minFee?: number | null;
    expiresAt?: string | null;
    maxUses?: number | null;
    perCustomerLimit?: number;
    note?: string;
  };
  const created = await discountRepository.create({
    code: normalizeCode(b.code),
    kind: b.kind,
    value: b.value,
    maxDiscount: b.maxDiscount || null,
    minFee: b.minFee || null,
    expiresAt: b.expiresAt ? new Date(b.expiresAt) : null,
    maxUses: b.maxUses ?? null,
    perCustomerLimit: b.perCustomerLimit ?? 1,
    note: b.note ?? "",
    createdBy: String(res.locals.staff.email),
  });
  if (!created) {
    res.status(409).json({ ok: false, error: "CodeExists", messageAr: "هذا الكود موجود مسبقاً" });
    return;
  }
  await auditPort.append({
    entryId: nextId("aud"),
    actorId: res.locals.staff.staffId,
    actionType: "DISCOUNT_CODE_CREATED",
    targetEntityId: created.id,
    beforeState: null,
    afterState: { code: created.code, kind: created.kind, value: created.value },
    occurredAt: new Date(),
  });
  res.status(201).json({ ok: true, discount: created, messageAr: "تم إنشاء كود الخصم" });
});

adminRouter.patch("/discounts/:discountId/active", validate(adminSchemas.discountActive), async (req, res) => {
  const updated = await discountRepository.setActive(req.params.discountId, req.body.isActive === true);
  if (!updated) {
    res.status(404).json({ ok: false, messageAr: "الكود غير موجود" });
    return;
  }
  await auditPort.append({
    entryId: nextId("aud"),
    actorId: res.locals.staff.staffId,
    actionType: updated.isActive ? "DISCOUNT_CODE_ENABLED" : "DISCOUNT_CODE_DISABLED",
    targetEntityId: updated.id,
    beforeState: null,
    afterState: { code: updated.code, isActive: updated.isActive },
    occurredAt: new Date(),
  });
  res.json({ ok: true, discount: updated });
});

/** The courier and parcel a deduction is charged against, in either storage mode. */
async function orderForDeduction(orderId: string) {
  if (prismaAdminRepo) return prismaAdminRepo.orderForDeduction(orderId);
  const order = [...b2cOrders, ...b2bOrders].find((o) => o.orderId === orderId) as
    | { assignedCourierId?: string | null; assignedCourierName?: string | null; trackingNumber: string; parcelBrief?: string }
    | undefined;
  // Seed orders name their courier instead of holding an id.
  const courierId =
    order?.assignedCourierId ?? couriers.find((c) => c.name === order?.assignedCourierName)?.courierId ?? null;
  return order
    ? { courierId, trackingNumber: order.trackingNumber, parcelBrief: order.parcelBrief ?? "" }
    : null;
}

adminRouter.get("/orders/:orderId/courier-deductions", validate(adminSchemas.orderOnly), async (req, res) => {
  const order = await orderForDeduction(req.params.orderId);
  const all = order?.courierId ? await ledger.deductions(order.courierId) : [];
  res.json({ ok: true, deductions: all.filter((d) => d.orderId === req.params.orderId) });
});

adminRouter.get("/couriers/:courierId/deductions", validate(adminSchemas.courierDeductions), async (req, res) => {
  res.json({ ok: true, deductions: await ledger.deductions(req.params.courierId) });
});

adminRouter.post("/orders/:orderId/courier-deduction", validate(adminSchemas.courierDeduction), async (req, res) => {
  const { orderId } = req.params;
  const order = await orderForDeduction(orderId);
  if (!order?.courierId) {
    res.status(409).json({ ok: false, error: "NoCourier", messageAr: "لا يوجد مندوب على هذا الطلب للخصم منه" });
    return;
  }
  const { reason, amount, note } = req.body as { reason: "DAMAGED" | "LOST" | "OTHER"; amount: number; note: string };
  const deduction = await ledger.deduct({
    courierId: order.courierId,
    orderId,
    trackingNumber: order.trackingNumber,
    parcelBrief: order.parcelBrief,
    amount,
    reason,
    note,
    recordedBy: String(res.locals.staff.fullName || res.locals.staff.email),
  });
  await auditPort.append({
    entryId: nextId("aud"),
    actorId: res.locals.staff.staffId,
    actionType: "COURIER_DEDUCTION_RECORDED",
    targetEntityId: orderId,
    beforeState: null,
    afterState: { deductionId: deduction.id, courierId: order.courierId, amount, reason },
    occurredAt: new Date(),
  });
  publishNotification({
    channel: "courier",
    targetId: order.courierId,
    eventType: "COURIER_DEDUCTION",
    titleAr: "خصم من محفظتك",
    bodyAr: `تم خصم ${amount} ₪ بسبب ${DEDUCTION_LABELS[reason]} (الطرد ${order.trackingNumber}). التفاصيل في محفظتك.`,
    orderId,
  });
  res.status(201).json({ ok: true, deduction, messageAr: "تم تسجيل الخصم وإشعار المندوب" });
});

adminRouter.post(
  "/orders/:orderId/courier-deduction/:deductionId/void",
  validate(adminSchemas.voidDeduction),
  async (req, res) => {
    const { orderId, deductionId } = req.params;
    const voided = await ledger.voidDeduction(deductionId, String(res.locals.staff.email));
    if (!voided || voided.orderId !== orderId) {
      res.status(409).json({ ok: false, error: "NotVoidable", messageAr: "الخصم غير موجود أو تم إلغاؤه سابقاً" });
      return;
    }
    await auditPort.append({
      entryId: nextId("aud"),
      actorId: res.locals.staff.staffId,
      actionType: "COURIER_DEDUCTION_VOIDED",
      targetEntityId: orderId,
      beforeState: { deductionId, amount: voided.amount },
      afterState: { voided: true },
      occurredAt: new Date(),
    });
    publishNotification({
      channel: "courier",
      targetId: voided.courierId,
      eventType: "COURIER_DEDUCTION_VOIDED",
      titleAr: "إلغاء خصم",
      bodyAr: `تم إلغاء خصم ${voided.amount} ₪ (الطرد ${voided.trackingNumber}) وإعادته لمحفظتك.`,
      orderId,
    });
    res.json({ ok: true, deduction: voided, messageAr: "تم إلغاء الخصم" });
  },
);

adminRouter.get("/orders/:orderId/delivery-proof", validate(adminSchemas.orderOnly), async (req, res) => {
  const { orderId } = req.params;
  const photoUrl = prismaAdminRepo ? await prismaAdminRepo.getDeliveryProof(orderId) : (deliveryProofs.get(orderId) ?? null);
  res.json({ ok: true, photoUrl });
});

adminRouter.post("/orders/:orderId/payment-decision", validate(adminSchemas.paymentDecision), async (req, res) => {
  const { orderId } = req.params;
  const decision = req.body?.decision === "CONFIRMED" ? "CONFIRMED" : "REJECTED";
  const note = typeof req.body?.note === "string" ? req.body.note.trim() : undefined;
  let decided = false;
  if (prismaAdminRepo) {
    decided = await prismaAdminRepo.reviewPayment({
      orderId,
      decision,
      note,
      reviewerId: res.locals.staff.staffId,
    });
  } else {
    const order =
      b2cOrders.find((o) => o.orderId === orderId) ?? b2bOrders.find((o) => o.orderId === orderId);
    const batchId = (order as { batchId?: string | null } | undefined)?.batchId;
    const covered = batchId ? b2bOrders.filter((o) => o.batchId === batchId) : order ? [order] : [];
    for (const item of covered) {
      if (item.receipt?.status !== "PENDING_REVIEW") continue;
      item.receipt.status = decision;
      if (decision === "REJECTED") {
        item.status = "CANCELLED";
        await discountRepository.release(item.orderId);
      }
      decided = true;
    }
  }
  if (!decided) {
    res.status(409).json({
      ok: false,
      error: "PaymentNotPending",
      messageAr: "لا توجد دفعة بانتظار المراجعة لهذا الطلب",
    });
    return;
  }
  await auditPort.append({
    entryId: nextId("aud"),
    actorId: res.locals.staff.staffId,
    actionType: decision === "CONFIRMED" ? "PAYMENT_CONFIRMED" : "PAYMENT_REJECTED",
    targetEntityId: orderId,
    beforeState: { paymentStatus: "PENDING_REVIEW" },
    afterState: { paymentStatus: decision, note: note ?? null },
    occurredAt: new Date(),
  });
  // A confirmed transfer is an Operations check; the customer sees "order accepted" once Operations approve.
  if (decision !== "CONFIRMED") {
    await notifyOrderCustomer({
      eventType: "PAYMENT_REJECTED",
      titleAr: "لم يتم تأكيد الدفع",
      bodyAr: `تعذر تأكيد إشعار التحويل وتم إلغاء الطلب. ${note ?? ""}`.trim(),
      orderId,
    });
  }
  res.json({
    ok: true,
    decision,
    messageAr: decision === "CONFIRMED" ? "تم تسجيل الطلب كمدفوع" : "تم رفض الدفع وإلغاء الطلب",
  });
});

adminRouter.post("/zones", validate(adminSchemas.createZone), async (req, res) => {
  const name = String(req.body?.name ?? "").trim();
  const governorate = String(req.body?.governorate ?? "GAZA") as
    | "NORTH_GAZA"
    | "GAZA"
    | "MIDDLE_AREA"
    | "KHAN_YUNIS"
    | "RAFAH";
  const deliveryFee = Number(req.body?.deliveryFee) > 0 ? Number(req.body.deliveryFee) : null;
  if (name.length < 2) {
    res.status(400).json({ ok: false, messageAr: "يرجى إدخال اسم المنطقة" });
    return;
  }
  if (prismaAdminRepo) {
    try {
      const zone = await prismaAdminRepo.createServiceZone({ name, governorate, deliveryFee });
      res.status(201).json({ ok: true, zone });
    } catch {
      res.status(400).json({ ok: false, messageAr: "المنطقة موجودة مسبقاً" });
    }
    return;
  }
  if (serviceZones.some((z) => z.name === name)) {
    res.status(400).json({ ok: false, messageAr: "المنطقة موجودة مسبقاً" });
    return;
  }
  const zone = { id: nextId("zone"), name, governorate, isActive: true, deliveryFee };
  serviceZones.push(zone);
  res.status(201).json({ ok: true, zone });
});

adminRouter.patch("/zones/:zoneId", validate(adminSchemas.updateZone), async (req, res) => {
  const patch: { isActive?: boolean; deliveryFee?: number | null } = {};
  if (typeof req.body?.isActive === "boolean") patch.isActive = req.body.isActive;
  // Zero or null clears the fee so the flat base fee applies again.
  if (req.body?.deliveryFee !== undefined) {
    patch.deliveryFee = Number(req.body.deliveryFee) > 0 ? Number(req.body.deliveryFee) : null;
  }
  if (prismaAdminRepo) {
    await prismaAdminRepo.updateServiceZone(req.params.zoneId, patch);
  } else {
    const zone = serviceZones.find((z) => z.id === req.params.zoneId);
    if (zone) Object.assign(zone, patch);
  }
  res.json({ ok: true, ...patch });
});

adminRouter.delete("/zones/:zoneId", validate(adminSchemas.deleteZone), async (req, res) => {
  if (prismaAdminRepo) {
    await prismaAdminRepo.deleteServiceZone(req.params.zoneId);
  } else {
    const index = serviceZones.findIndex((z) => z.id === req.params.zoneId);
    if (index >= 0) serviceZones.splice(index, 1);
  }
  res.json({ ok: true });
});

adminRouter.post("/zone-pricing", validate(adminSchemas.zonePricing), async (req, res) => {
  const fromZone = String(req.body?.fromZone ?? "").trim();
  const toZone = String(req.body?.toZone ?? "").trim();
  const fixedFee = Number(req.body?.fixedFee ?? 0);
  const expressFee = req.body?.expressFee ? Number(req.body.expressFee) : null;
  const rawDistance = req.body?.distanceKm;
  const distanceKm =
    rawDistance !== undefined && rawDistance !== null && rawDistance !== "" && Number(rawDistance) > 0
      ? Number(rawDistance)
      : null;
  if (!fromZone || !toZone || fixedFee <= 0) {
    res.status(400).json({ ok: false, messageAr: "يرجى تحديد المنطقتين والسعر الثابت" });
    return;
  }
  if (prismaAdminRepo) {
    const rule = await prismaAdminRepo.upsertZonePricingRule({
      fromZone,
      toZone,
      fixedFee,
      expressFee,
      distanceKm,
    });
    res.status(201).json({ ok: true, rule });
    return;
  }
  const rule = { id: nextId("rule"), fromZone, toZone, fixedFee, expressFee, distanceKm };
  const index = zonePairRules.findIndex((r) => r.fromZone === fromZone && r.toZone === toZone);
  if (index >= 0) zonePairRules[index] = { ...rule, id: zonePairRules[index].id };
  else zonePairRules.push(rule);
  res.status(201).json({ ok: true, rule });
});

adminRouter.delete("/zone-pricing/:ruleId", validate(adminSchemas.deleteZonePricing), async (req, res) => {
  if (prismaAdminRepo) {
    await prismaAdminRepo.deleteZonePricingRule(req.params.ruleId);
  } else {
    const index = zonePairRules.findIndex((r) => r.id === req.params.ruleId);
    if (index >= 0) zonePairRules.splice(index, 1);
  }
  res.json({ ok: true });
});
