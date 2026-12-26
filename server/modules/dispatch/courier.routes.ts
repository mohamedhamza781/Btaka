import { commissionRatio } from "../finance/commission.ts";
import { notifyOrderCustomer } from "../support/notify-order-customer.ts";
import { courierLabel, orderRef } from "../support/order-label.ts";
import { Router } from "express";
import { catchAsyncErrors } from "../../shared/http-errors.ts";
import { validate } from "../../shared/validation.ts";
import { courierSchemas } from "../../shared/schemas.ts";
import {
  getActiveCourierTasks,
  submitLeaveOrShiftRequest,
  submitMaintenanceReport,
  syncOfflineMutations,
} from "../dispatch/courier-ops.ts";
import type { OfflineMutation } from "../dispatch/types.ts";
import {
  b2cOrders,
  courierOrders,
  couriers,
  deliveryProofs,
  leaveRequests,
  maintenanceReports,
  operationsState,
  processedIdempotency,
  sharedPorts,
} from "../../shared/store.ts";
import { PrismaDispatchRepository } from "../../adapters/prisma/dispatch-repository.adapter.ts";
import { publishNotification } from "../support/realtime-hub.ts";
import { presentImage, removeImage, storeImage } from "../../adapters/cloudflare/media.ts";
import { activeDeductionTotal, netEarnings, round2 } from "../finance/ledger.ts";
import { ledger } from "../admin/admin.routes.ts";
import { prisma } from "../../adapters/prisma/client.ts";

export const courierRouter = catchAsyncErrors(Router());

/** Stage names for staff notices; a raw status code must never reach an Arabic alert. */
const STAGE_AR: Record<string, string> = {
  PARCEL_PICKED_UP: "تم الاستلام",
  OUT_FOR_DELIVERY: "في الطريق للتسليم",
  DELIVERED: "تم التسليم",
};

const useDb = Boolean(process.env.DATABASE_URL);
const prismaDispatch = useDb ? new PrismaDispatchRepository() : null;

const courierRepo = {
  async findById(id: string) {
    if (prismaDispatch) return prismaDispatch.findById(id);
    return couriers.find((c) => c.courierId === id) ?? null;
  },
};

const taskRepo = {
  async findByCourierId(id: string) {
    if (prismaDispatch) return prismaDispatch.findByCourierId(id);
    return courierOrders.filter((o) => o.assignedCourierId === id);
  },
  async findOrderById(id: string) {
    if (prismaDispatch) return prismaDispatch.findOrderById(id);
    return courierOrders.find((o) => o.orderId === id) ?? null;
  },
  async saveOrder(
    o: (typeof courierOrders)[number],
    fromStatus?: (typeof courierOrders)[number]["status"],
  ) {
    if (prismaDispatch) return prismaDispatch.saveOrder(o, fromStatus);
    const idx = courierOrders.findIndex((x) => x.orderId === o.orderId);
    if (idx < 0 || (fromStatus && courierOrders[idx].status !== fromStatus)) return false;
    courierOrders[idx] = o;
    return true;
  },
};

const requestRepo = {
  async saveMaintenanceReport(r: (typeof maintenanceReports)[number]) {
    if (prismaDispatch) {
      await prismaDispatch.saveMaintenanceReport(r);
      return;
    }
    maintenanceReports.push(r);
  },
  async saveLeaveOrShiftRequest(r: (typeof leaveRequests)[number]) {
    if (prismaDispatch) {
      await prismaDispatch.saveLeaveOrShiftRequest(r);
      return;
    }
    leaveRequests.push(r);
  },
};

function alertStaff(titleAr: string, bodyAr: string): void {
  for (const channel of ["ops", "admin"] as const) {
    publishNotification({ channel, eventType: "COURIER_REQUEST", titleAr, bodyAr });
  }
}

const adminAlert = {
  async notifyMaintenanceReport() {
    alertStaff("بلاغ صيانة من مندوب", "افتح قسم بلاغات المناديب للاطلاع.");
  },
  async notifyLeaveOrShiftRequest() {
    alertStaff("طلب إجازة أو تغيير شفت", "افتح قسم بلاغات المناديب للاطلاع.");
  },
};

courierRouter.get("/tasks", validate(courierSchemas.own), async (req, res) => {
  const courierId = String(res.locals.userId);
  const result = await getActiveCourierTasks({ couriers: courierRepo, tasks: taskRepo }, courierId);
  res.json(result);
});

// Emit real-time updates after sync/fail/respond

courierRouter.post("/sync", validate(courierSchemas.sync), async (req, res) => {
  const courierId = String(res.locals.userId);
  const mutations = (req.body?.mutations ?? []) as OfflineMutation[];
  const result = await syncOfflineMutations(
    {
      couriers: courierRepo,
      tasks: taskRepo,
      idempotency: {
        async hasProcessed(k) {
          if (prismaDispatch) return prismaDispatch.hasProcessed(k);
          return processedIdempotency.has(k);
        },
        async markProcessed(k) {
          if (prismaDispatch) {
            await prismaDispatch.markProcessed(k);
            return;
          }
          processedIdempotency.add(k);
        },
      },
    },
    courierId,
    mutations,
  );
  // A refused update (staff may have moved the order already) must not notify anyone.
  const applied = result.ok ? result.outcomes.filter((o) => o.status === "APPLIED") : [];
  const last = mutations.find((m) => m.idempotencyKey === applied.at(-1)?.idempotencyKey);
  if (last) {
    const lastRef = await orderRef(last.orderId);
    for (const channel of ["ops", "admin"] as const) {
      publishNotification({
        channel,
        eventType: "DELIVERY_STAGE_UPDATED",
        titleAr: "تحديث مرحلة التوصيل",
        bodyAr: `الطرد${lastRef}: ${STAGE_AR[last.targetStatus] ?? "مرحلة جديدة"}.`,
        orderId: last.orderId,
      });
    }
    // The customer follows four stages only: accepted, on the way, picked up, delivered.
    if (last.targetStatus !== "OUT_FOR_DELIVERY") {
      await notifyOrderCustomer({
        eventType: "DELIVERY_STAGE_UPDATED",
        titleAr: "تحديث حالة طردك",
        bodyAr: last.targetStatus === "DELIVERED" ? "تم تسليم الطرد للمستلم." : "استلمت الطرد من المُرسِل.",
        orderId: last.orderId,
      }, {
        // Collecting the parcel from the sorting centre is not "picked up from the sender" again.
        skipWhenSortingStage: last.targetStatus === "DELIVERED" ? [] : ["SORTED_FOR_DELIVERY"],
      });
    }
  }
  res.json(result);
});

// The delivery is confirmed first; the photo is a separate, optional step (Story 33).
courierRouter.post("/proof", validate(courierSchemas.proof), async (req, res) => {
  const courierId = String(res.locals.userId);
  const { orderId, photo } = req.body as { orderId: string; photo: string };
  let saved: boolean;
  if (prismaDispatch) {
    saved = await prismaDispatch.saveDeliveryProof(courierId, orderId, await storeImage(photo, "delivery-proofs"));
  } else {
    const order = courierOrders.find((o) => o.orderId === orderId);
    saved = order?.assignedCourierId === courierId && order.status === "DELIVERED" && !deliveryProofs.has(orderId);
    if (saved) deliveryProofs.set(orderId, photo);
  }
  if (!saved) {
    res.status(409).json({ ok: false, messageAr: "تعذر حفظ الصورة: الطرد غير مسلّم أو غير تابع لك أو له صورة محفوظة" });
    return;
  }
  res.status(201).json({ ok: true });
});

courierRouter.post("/maintenance", validate(courierSchemas.maintenance), async (req, res) => {
  const courierId = String(res.locals.userId);
  const description = String(req.body?.description ?? "");
  const result = await submitMaintenanceReport(
    {
      couriers: courierRepo,
      requests: requestRepo,
      adminAlert,
      clock: sharedPorts.clock,
      ids: sharedPorts.ids,
    },
    courierId,
    description,
  );
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.status(201).json(result);
});

courierRouter.post("/leave", validate(courierSchemas.leave), async (req, res) => {
  const courierId = String(res.locals.userId);
  const requestType = req.body?.requestType === "SHIFT_CHANGE" ? "SHIFT_CHANGE" : "LEAVE";
  const details = String(req.body?.details ?? "");
  const result = await submitLeaveOrShiftRequest(
    {
      couriers: courierRepo,
      requests: requestRepo,
      adminAlert,
      clock: sharedPorts.clock,
      ids: sharedPorts.ids,
    },
    courierId,
    requestType,
    details,
  );
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.status(201).json(result);
});

/** In-memory mode: nothing is earned, but recorded deductions are still shown. */
async function memoryWallet(courierId: string) {
  const [deductions, payouts] = await Promise.all([
    ledger.deductions(courierId),
    ledger.list("COURIER", courierId),
  ]);
  const deductedTotal = activeDeductionTotal(deductions);
  const paidTotal = payouts.reduce((sum, p) => sum + p.amount, 0);
  return {
    earningsBalance: round2(netEarnings(0, deductedTotal) - paidTotal),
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
    codCustody: 0,
    todayEarnings: 0,
    todayDeliveredCount: 0,
  };
}

courierRouter.get("/dashboard", validate(courierSchemas.own), async (req, res) => {
  const courierId = String(res.locals.userId);

  if (prismaDispatch) {
    const data = await prismaDispatch.getDriverDashboard(courierId);
    if (!data) {
      res.status(404).json({ ok: false, messageAr: "المندوب غير موجود" });
      return;
    }
    res.json({ ok: true, ...data });
    return;
  }

  const courier = couriers.find((c) => c.courierId === courierId) ?? couriers[0];
  const assigned = courierOrders.filter((o) => o.assignedCourierId === courier.courierId);
  const availableOrders = b2cOrders
    .filter((o) => o.status === "AWAITING_COURIER_ASSIGNMENT" && !o.assignedCourierName)
    .map((o) => ({
      orderId: o.orderId,
      trackingNumber: o.trackingNumber,
      status: o.status,
      parcelBrief: o.parcelBrief,
      serviceType: o.serviceType,
      driverFee: Math.round(o.quote.feeAmount * commissionRatio(operationsState.driverCommissionPct) * 100) / 100,
      feePayer: "CUSTOMER",
      codAmount: 0,
      createdAt: o.createdAt,
      sender: o.sender,
      recipient: o.recipient,
    }));
  const memMeta = courier as unknown as {
    bankName?: string;
    bankAccountNumber?: string;
    walletNumber?: string;
    lastPayoutRequestAt?: Date | null;
  };
  const lastReqMs = memMeta.lastPayoutRequestAt ? memMeta.lastPayoutRequestAt.getTime() : null;
  const nextPayoutAllowedAt = lastReqMs ? new Date(lastReqMs + 7 * 86_400_000).toISOString() : null;

  res.json({
    ok: true,
    courier: {
      ...courier,
      vehicleName: (courier as { vehicleName?: string }).vehicleName ?? "",
      avatarUrl: inMemoryCourierAvatars.get(courier.courierId) ?? null,
      completedCount: 0,
      ratingAverage: null,
      ratingCount: 0,
      bankName: memMeta.bankName ?? "",
      bankAccountNumber: memMeta.bankAccountNumber ?? "",
      walletNumber: memMeta.walletNumber ?? "",
      lastPayoutRequestAt: memMeta.lastPayoutRequestAt?.toISOString() ?? null,
      nextPayoutAllowedAt,
    },
    activeOrders: assigned.map((o) => ({
      orderId: o.orderId,
      trackingNumber: o.trackingNumber,
      status: o.status,
      parcelBrief: o.parcelBrief,
      serviceType: "STANDARD",
      driverFee: Math.round(o.feeAmount * commissionRatio(operationsState.driverCommissionPct) * 100) / 100,
      feePayer: "CUSTOMER",
      codAmount: 0,
      createdAt: new Date(),
      sender: { name: "مرسل", phone: "0599111222", address: o.pickupAddress },
      recipient: { name: o.recipientName, phone: o.recipientPhone, address: o.deliveryAddress },
    })),
    availableOrders,
    historyOrders: [],
    wallet: await memoryWallet(courier.courierId),
  });
});

courierRouter.post("/accept", validate(courierSchemas.accept), async (req, res) => {
  const courierId = String(res.locals.userId);
  const orderId = String(req.body?.orderId ?? "");
  if (!orderId) {
    res.status(400).json({ ok: false, messageAr: "معرف الطلب مطلوب" });
    return;
  }
  if (prismaDispatch) {
    const out = await prismaDispatch.acceptOrder(courierId, orderId);
    if (!out.ok) {
      res.status(out.conflict ? 409 : 400).json(out);
      return;
    }
    publishNotification({
      channel: "courier",
      targetId: null,
      eventType: "ORDER_CLAIMED",
      titleAr: "تم استلام الطلب من أحد الكباتن",
      bodyAr: `تم قبول الطلب (${out.order?.trackingNumber ?? orderId}) وإغلاقه.`,
      orderId,
      trackingNumber: out.order?.trackingNumber,
    });
    for (const channel of ["ops", "admin"] as const) {
      publishNotification({
        channel,
        eventType: "DRIVER_ACCEPTED",
        titleAr: "قبل المندوب الطلب",
        bodyAr: `تم قبول الطلب (${out.order?.trackingNumber ?? orderId}) بنجاح.`,
        orderId,
      });
    }
    await notifyOrderCustomer({
      eventType: "COURIER_ASSIGNED",
      titleAr: "تم قبول طلبك — السائق في الطريق إليك",
      bodyAr: "وافق السائق على طلبك وهو الآن في الطريق إليك لاستلام الطرد.",
      orderId,
    }, { skipWhenSortingStage: ["PICKUP_FOR_SORTING"] });
    res.json({ ok: true, order: out.order });
    return;
  }

  // Atomic in-memory claim: checked & mutated synchronously before any await.
  const courier = couriers.find((c) => c.courierId === courierId);
  if (!courier || !courier.isActive) {
    res.status(403).json({ ok: false, messageAr: "حساب المندوب غير مفعّل" });
    return;
  }
  const memOrder = b2cOrders.find((o) => o.orderId === orderId);
  if (!memOrder) {
    res.status(404).json({ ok: false, messageAr: "الطلب غير موجود" });
    return;
  }
  if (
    (memOrder.status !== "AWAITING_COURIER_ASSIGNMENT" && memOrder.status !== "CREATED") ||
    (memOrder.assignedCourierName && memOrder.assignedCourierName !== courier.name)
  ) {
    res.status(409).json({
      ok: false,
      conflict: true,
      messageAr: "سبقك مندوب آخر لاستلام هذا الطلب أو لم يعد متاحاً",
    });
    return;
  }
  memOrder.assignedCourierName = courier.name;
  memOrder.status = "COURIER_ASSIGNED";
  memOrder.timeline.push({ status: "COURIER_ASSIGNED", occurredAt: new Date() });
  if (!courierOrders.some((co) => co.orderId === orderId)) {
    courierOrders.push({
      orderId: memOrder.orderId,
      trackingNumber: memOrder.trackingNumber,
      assignedCourierId: courier.courierId,
      status: "COURIER_ASSIGNED",
      pickupAddress: memOrder.sender.address,
      deliveryAddress: memOrder.recipient.address,
      recipientName: memOrder.recipient.name,
      recipientPhone: memOrder.recipient.phone,
      parcelBrief: memOrder.parcelBrief,
      feeAmount: memOrder.quote.feeAmount,
      paymentMethod: memOrder.receipt?.method ?? "E_WALLET",
      courierRating: null,
    });
  }
  publishNotification({
    channel: "courier",
    targetId: null,
    eventType: "ORDER_CLAIMED",
    titleAr: "تم استلام الطلب من أحد الكباتن",
    bodyAr: `تم قبول الطلب (${memOrder.trackingNumber}) وإغلاقه.`,
    orderId,
    trackingNumber: memOrder.trackingNumber,
  });
  res.json({
    ok: true,
    order: {
      orderId: memOrder.orderId,
      trackingNumber: memOrder.trackingNumber,
      parcelBrief: memOrder.parcelBrief,
      serviceType: memOrder.serviceType,
      driverFee: Math.round(memOrder.quote.feeAmount * commissionRatio(operationsState.driverCommissionPct) * 100) / 100,
      sender: memOrder.sender,
      recipient: memOrder.recipient,
    },
  });
});

courierRouter.post("/availability", validate(courierSchemas.availability), async (req, res) => {
  const courierId = String(res.locals.userId);
  const isAvailable = Boolean(req.body?.isAvailable);
  if (prismaDispatch) {
    await prismaDispatch.updateAvailability(courierId, isAvailable);
  } else {
    const c = couriers.find((x) => x.courierId === courierId);
    if (c) c.isAvailable = isAvailable;
  }
  res.json({ ok: true, isAvailable });
});

courierRouter.post("/fail", validate(courierSchemas.fail), async (req, res) => {
  const courierId = String(res.locals.userId);
  const orderId = String(req.body?.orderId ?? "");
  const reason = String(req.body?.reason ?? "تعذر التسليم");
  if (prismaDispatch) {
    const out = await prismaDispatch.failOrder(courierId, orderId, reason);
    if (!out.ok) {
      res.status(400).json(out);
      return;
    }
  }
  const failedRef = await orderRef(orderId);
  for (const channel of ["ops", "admin"] as const) {
    publishNotification({
      channel,
      eventType: "DELIVERY_FAILED",
      titleAr: "تنبيه: تعذر تسليم طرد",
      bodyAr: `تعذر تسليم الطرد${failedRef}: ${reason}`,
      orderId,
    });
  }
  await notifyOrderCustomer({
    eventType: "DELIVERY_FAILED",
    titleAr: "تحديث بخصوص طردك",
    bodyAr: `تعذر التسليم: ${reason} — ستتواصل معك العمليات.`,
    orderId,
  });
  res.json({ ok: true, reason });
});

const WEEK_MS = 7 * 86_400_000;

courierRouter.post("/payout", validate(courierSchemas.payout), async (req, res) => {
  const courierId = String(res.locals.userId);
  const amount = Number(req.body?.amount ?? 0);
  if (amount <= 0) {
    res.status(400).json({ ok: false, messageAr: "لا يوجد رصيد متاح للصرف" });
    return;
  }

  const now = new Date();
  if (prismaDispatch) {
    const row = await prisma.courier.findUnique({
      where: { id: courierId },
      select: { lastPayoutRequestAt: true, name: true },
    });
    if (row?.lastPayoutRequestAt && now.getTime() - row.lastPayoutRequestAt.getTime() < WEEK_MS) {
      const nextDate = new Date(row.lastPayoutRequestAt.getTime() + WEEK_MS).toLocaleDateString("ar-PS");
      res.status(429).json({
        ok: false,
        messageAr: `يمكنك طلب صرف الأرباح مرة واحدة فقط كل أسبوع. الموعد المتاح القادم: ${nextDate}`,
      });
      return;
    }
    await prisma.courier.update({
      where: { id: courierId },
      data: { lastPayoutRequestAt: now },
    });
  } else {
    const c = couriers.find((x) => x.courierId === courierId) as
      | ((typeof couriers)[number] & { lastPayoutRequestAt?: Date | null })
      | undefined;
    if (c?.lastPayoutRequestAt && now.getTime() - c.lastPayoutRequestAt.getTime() < WEEK_MS) {
      const nextDate = new Date(c.lastPayoutRequestAt.getTime() + WEEK_MS).toLocaleDateString("ar-PS");
      res.status(429).json({
        ok: false,
        messageAr: `يمكنك طلب صرف الأرباح مرة واحدة فقط كل أسبوع. الموعد المتاح القادم: ${nextDate}`,
      });
      return;
    }
    if (c) c.lastPayoutRequestAt = now;
  }

  const payoutCourier = await courierLabel(courierId);
  for (const channel of ["ops", "admin"] as const) {
    publishNotification({
      channel,
      eventType: "COURIER_PAYOUT_REQUEST",
      titleAr: "طلب صرف أرباح من مندوب",
      bodyAr: `طلب المندوب ${payoutCourier} صرف أرباح بقيمة ${amount} ₪.`,
    });
  }

  const nextPayoutAllowedAt = new Date(now.getTime() + WEEK_MS).toISOString();
  res.json({
    ok: true,
    nextPayoutAllowedAt,
    messageAr: `تم إرسال طلب صرف أرباح بقيمة ${amount} ₪ للإدارة (متاح مرة واحدة كل أسبوع)`,
  });
});

// Without a database there is nowhere durable to keep an R2 address.
const inMemoryCourierAvatars = new Map<string, string>();

courierRouter.put("/avatar", validate(courierSchemas.avatar), async (req, res) => {
  const courierId = String(res.locals.userId);
  const image = String(req.body.image);
  if (!prismaDispatch) {
    if (image) inMemoryCourierAvatars.set(courierId, image);
    else inMemoryCourierAvatars.delete(courierId);
    res.json({ ok: true, url: image || null });
    return;
  }
  const previous = (await prisma.courier.findUnique({ where: { id: courierId }, select: { avatarUrl: true } }))
    ?.avatarUrl ?? null;
  const stored = image ? await storeImage(image, "avatars") : null;
  await prisma.courier.update({ where: { id: courierId }, data: { avatarUrl: stored } });
  if (previous && previous !== stored) await removeImage(previous);
  res.json({ ok: true, url: presentImage(stored) });
});

courierRouter.post("/bank", validate(courierSchemas.bank), async (req, res) => {
  const courierId = String(res.locals.userId);
  const bankName = String(req.body?.bankName ?? "").trim();
  const bankAccountNumber = String(req.body?.bankAccountNumber ?? "").trim();
  const walletNumber = String(req.body?.walletNumber ?? "").trim();

  if (prismaDispatch) {
    await prisma.courier.update({
      where: { id: courierId },
      data: { bankName, bankAccountNumber, walletNumber },
    });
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
  res.json({ ok: true, bankName, bankAccountNumber, walletNumber, messageAr: "تم حفظ بيانات الحساب البنكي والمحفظة" });
});

// A store's non-urgent parcel reaches the sorting centre; Operations then route a delivery courier by area.
courierRouter.post("/handover-sorting", validate(courierSchemas.handover), async (req, res) => {
  const courierId = String(res.locals.userId);
  const orderId = String(req.body?.orderId ?? "");
  const out = prismaDispatch ? await prismaDispatch.handoverToSorting(courierId, orderId) : null;
  if (!out) {
    res.status(409).json({ ok: false, messageAr: "لا يمكن تسليم هذا الطلب للفرز في حالته الحالية" });
    return;
  }
  const where = out.hub ? ` (${out.hub})` : "";
  for (const channel of ["ops", "admin"] as const) {
    publishNotification({
      channel,
      eventType: "SORTING_ARRIVED",
      titleAr: "وصل طلب إلى نقطة الفرز",
      bodyAr: `سلّم المندوب الطلب ${out.trackingNumber} إلى نقطة الفرز${where} — جاهز لتوجيه مندوب التوصيل.`,
      orderId,
      trackingNumber: out.trackingNumber,
    });
  }
  if (out.merchantId) {
    publishNotification({
      channel: "merchant",
      targetId: out.merchantId,
      eventType: "SORTING_ARRIVED",
      titleAr: "وصل طلبك إلى نقطة الفرز",
      bodyAr: `الطلب ${out.trackingNumber} الآن في نقطة الفرز${where} وسيُوجَّه لمندوب التوصيل حسب المنطقة.`,
      orderId,
      trackingNumber: out.trackingNumber,
    });
  }
  await notifyOrderCustomer({
    eventType: "DELIVERY_STAGE_UPDATED",
    titleAr: "تحديث حالة طردك",
    bodyAr: "وصل الطرد إلى مركز الفرز.",
    orderId,
  }, { customerOnly: true });
  res.json({ ok: true, messageAr: "تم تسليم الطلب لنقطة الفرز" });
});

courierRouter.post("/respond", validate(courierSchemas.respond), async (req, res) => {
  const courierId = String(res.locals.userId);
  const orderId = String(req.body?.orderId ?? "");
  const decision = req.body?.decision === "REJECTED" ? "REJECTED" : "ACCEPTED";
  const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";

  if (!orderId) {
    res.status(400).json({ ok: false, messageAr: "معرف الطلب مطلوب" });
    return;
  }
  if (decision === "REJECTED" && reason.length < 2) {
    res.status(400).json({ ok: false, messageAr: "يرجى كتابة سبب رفض الطلب" });
    return;
  }

  if (prismaDispatch) {
    const out = await prismaDispatch.respondToAssignment(courierId, orderId, decision, reason);
    if (!out.ok) {
      res.status(400).json(out);
      return;
    }
  } else {
    const memOrder = b2cOrders.find((o) => o.orderId === orderId);
    if (memOrder && decision === "REJECTED") {
      (memOrder as { courierAccept?: string; failureReason?: string }).courierAccept = "REJECT_PENDING";
      (memOrder as { failureReason?: string }).failureReason = reason;
      memOrder.timeline.push({ status: memOrder.status, occurredAt: new Date(), note: `طلب رفض من المندوب: ${reason}` });
    } else if (memOrder && decision === "ACCEPTED") {
      (memOrder as { courierAccept?: string }).courierAccept = "ACCEPTED";
    }
  }

  for (const channel of ["ops", "admin"] as const) {
    publishNotification({
      channel,
      eventType: decision === "ACCEPTED" ? "DRIVER_ACCEPTED" : "DRIVER_REJECT_REQUESTED",
      titleAr: decision === "ACCEPTED" ? "قبل السائق الطلب" : "طلب رفض مهمة من مندوب",
      bodyAr:
        decision === "ACCEPTED"
          ? `قبل السائق الطلب (${orderId}) وبدأ مراحل التوصيل.`
          : `طلب السائق الاعتذار عن الطلب (${orderId}) — السبب: ${reason}. يرجى الموافقة أو الرفض.`,
      orderId,
    });
  }
  if (decision === "ACCEPTED") {
    await notifyOrderCustomer({
      eventType: "DRIVER_ACCEPTED",
      titleAr: "تم قبول طلبك — السائق في الطريق إليك",
      bodyAr: "قبل السائق طلبك وهو الآن في الطريق إليك لاستلام الطرد.",
      orderId,
    }, { skipWhenSortingStage: ["PICKUP_FOR_SORTING"] });
  }
  res.json({
    ok: true,
    decision,
    pendingApproval: decision === "REJECTED",
    messageAr:
      decision === "ACCEPTED"
        ? "تم قبول الطلب، يمكنك البدء بمراحل التوصيل"
        : "تم إرسال طلب الرفض مع السبب للإدارة للمراجعة والموافقة",
  });
});
