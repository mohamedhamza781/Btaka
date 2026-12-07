import { Router } from "express";
import {
  getActiveCourierTasks,
  submitLeaveOrShiftRequest,
  submitMaintenanceReport,
  syncOfflineMutations,
} from "../dispatch/courier-ops.ts";
import type { OfflineMutation } from "../dispatch/types.ts";
import {
  courierOrders,
  couriers,
  leaveRequests,
  maintenanceReports,
  processedIdempotency,
  sharedPorts,
} from "../../shared/store.ts";
import { PrismaDispatchRepository } from "../../adapters/prisma/dispatch-repository.adapter.ts";
import { publishNotification } from "../support/realtime-hub.ts";

export const courierRouter = Router();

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
  async saveOrder(o: (typeof courierOrders)[number]) {
    if (prismaDispatch) {
      await prismaDispatch.saveOrder(o);
      return;
    }
    const idx = courierOrders.findIndex((x) => x.orderId === o.orderId);
    if (idx >= 0) courierOrders[idx] = o;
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

const adminAlert = {
  async notifyMaintenanceReport() {},
  async notifyLeaveOrShiftRequest() {},
};

courierRouter.get("/tasks", async (req, res) => {
  const courierId = typeof req.query.courierId === "string" && req.query.courierId
    ? req.query.courierId
    : "drv_1";
  const result = await getActiveCourierTasks({ couriers: courierRepo, tasks: taskRepo }, courierId);
  res.json(result);
});

// Emit real-time updates after sync/fail/respond

courierRouter.post("/sync", async (req, res) => {
  const courierId = typeof req.body?.courierId === "string" && req.body.courierId
    ? req.body.courierId
    : "drv_1";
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
  if (result.ok && mutations.length > 0) {
    const last = mutations[mutations.length - 1];
    for (const channel of ["ops", "admin"] as const) {
      publishNotification({
        channel,
        eventType: "DELIVERY_STAGE_UPDATED",
        titleAr: "تحديث مرحلة التوصيل",
        bodyAr: `تم تحديث حالة الطرد (${last.orderId}) إلى ${last.targetStatus}.`,
        orderId: last.orderId,
      });
    }
    publishNotification({
      channel: "customer",
      eventType: "DELIVERY_STAGE_UPDATED",
      titleAr: "تحديث حالة طردك",
      bodyAr:
        last.targetStatus === "DELIVERED"
          ? "تم تسليم طردك بنجاح!"
          : last.targetStatus === "OUT_FOR_DELIVERY"
            ? "طردك الآن في الطريق للتسليم."
            : "تم استلام طردك من المُرسِل.",
      orderId: last.orderId,
    });
  }
  res.json(result);
});

courierRouter.post("/maintenance", async (req, res) => {
  const courierId = typeof req.body?.courierId === "string" && req.body.courierId
    ? req.body.courierId
    : "drv_1";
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

courierRouter.post("/leave", async (req, res) => {
  const courierId = typeof req.body?.courierId === "string" && req.body.courierId
    ? req.body.courierId
    : "drv_1";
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

courierRouter.get("/dashboard", async (req, res) => {
  const courierId =
    typeof req.query.courierId === "string" && req.query.courierId
      ? req.query.courierId
      : "drv_1";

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
  res.json({
    ok: true,
    courier: {
      ...courier,
      rating: 4.9,
      plateNumber: "G-4028-PS",
      completedCount: 0,
    },
    activeOrders: assigned.map((o) => ({
      orderId: o.orderId,
      trackingNumber: o.trackingNumber,
      status: o.status,
      parcelBrief: o.parcelBrief,
      serviceType: "STANDARD",
      feeAmount: o.feeAmount,
      driverFee: Math.round(o.feeAmount * 0.75 * 100) / 100,
      feePayer: "CUSTOMER",
      codAmount: 0,
      createdAt: new Date(),
      sender: { name: "مرسل", phone: "0599111222", address: o.pickupAddress },
      recipient: { name: o.recipientName, phone: o.recipientPhone, address: o.deliveryAddress },
    })),
    availableOrders: [],
    historyOrders: [],
    wallet: { earningsBalance: 0, codCustody: 0, todayEarnings: 0, todayDeliveredCount: 0 },
  });
});

courierRouter.post("/accept", async (req, res) => {
  const courierId =
    typeof req.body?.courierId === "string" && req.body.courierId
      ? req.body.courierId
      : "drv_1";
  const orderId = String(req.body?.orderId ?? "");
  if (!orderId) {
    res.status(400).json({ ok: false, messageAr: "معرف الطلب مطلوب" });
    return;
  }
  if (prismaDispatch) {
    const out = await prismaDispatch.acceptOrder(courierId, orderId);
    if (!out.ok) {
      res.status(400).json(out);
      return;
    }
    res.json({ ok: true });
    return;
  }
  res.json({ ok: true });
});

courierRouter.post("/availability", async (req, res) => {
  const courierId =
    typeof req.body?.courierId === "string" && req.body.courierId
      ? req.body.courierId
      : "drv_1";
  const isAvailable = Boolean(req.body?.isAvailable);
  if (prismaDispatch) {
    await prismaDispatch.updateAvailability(courierId, isAvailable);
  } else {
    const c = couriers.find((x) => x.courierId === courierId);
    if (c) c.isAvailable = isAvailable;
  }
  res.json({ ok: true, isAvailable });
});

courierRouter.post("/fail", async (req, res) => {
  const courierId =
    typeof req.body?.courierId === "string" && req.body.courierId
      ? req.body.courierId
      : "drv_1";
  const orderId = String(req.body?.orderId ?? "");
  const reason = String(req.body?.reason ?? "تعذر التسليم");
  if (prismaDispatch) {
    const out = await prismaDispatch.failOrder(courierId, orderId, reason);
    if (!out.ok) {
      res.status(400).json(out);
      return;
    }
  }
  for (const channel of ["ops", "admin"] as const) {
    publishNotification({
      channel,
      eventType: "DELIVERY_FAILED",
      titleAr: "تنبيه: تعذر تسليم طرد",
      bodyAr: `تعذر تسليم الطرد (${orderId}): ${reason}`,
      orderId,
    });
  }
  publishNotification({
    channel: "customer",
    eventType: "DELIVERY_FAILED",
    titleAr: "تحديث بخصوص طردك",
    bodyAr: `تعذر التسليم: ${reason} — ستتواصل معك العمليات.`,
    orderId,
  });
  res.json({ ok: true, reason });
});

courierRouter.post("/payout", (req, res) => {
  const amount = Number(req.body?.amount ?? 0);
  if (amount <= 0) {
    res.status(400).json({ ok: false, messageAr: "لا يوجد رصيد متاح للصرف" });
    return;
  }
  res.json({ ok: true, messageAr: `تم إرسال طلب صرف أرباح بقيمة ${amount} ₪ للإدارة` });
});

courierRouter.post("/respond", async (req, res) => {
  const courierId =
    typeof req.body?.courierId === "string" && req.body.courierId
      ? req.body.courierId
      : "drv_1";
  const orderId = String(req.body?.orderId ?? "");
  const decision = req.body?.decision === "REJECTED" ? "REJECTED" : "ACCEPTED";
  const reason = typeof req.body?.reason === "string" ? req.body.reason : undefined;

  if (!orderId) {
    res.status(400).json({ ok: false, messageAr: "معرف الطلب مطلوب" });
    return;
  }

  if (prismaDispatch) {
    const out = await prismaDispatch.respondToAssignment(courierId, orderId, decision, reason);
    if (!out.ok) {
      res.status(400).json(out);
      return;
    }
  }
  for (const channel of ["ops", "admin"] as const) {
    publishNotification({
      channel,
      eventType: decision === "ACCEPTED" ? "DRIVER_ACCEPTED" : "DRIVER_REJECTED",
      titleAr: decision === "ACCEPTED" ? "قبل السائق الطلب" : "رفض السائق الطلب",
      bodyAr:
        decision === "ACCEPTED"
          ? `قبل السائق الطلب (${orderId}) وبدأ مراحل التوصيل.`
          : `اعتذر السائق عن الطلب (${orderId}) — يرجى اختيار سائق بديل.`,
      orderId,
    });
  }
  publishNotification({
    channel: "customer",
    eventType: decision === "ACCEPTED" ? "DRIVER_ACCEPTED" : "DRIVER_REJECTED",
    titleAr: decision === "ACCEPTED" ? "السائق في طريقه لاستلام طردك" : "جاري تعيين سائق بديل",
    bodyAr:
      decision === "ACCEPTED"
        ? "قبل السائق طلبك وبدأت مراحل التوصيل."
        : "جاري إعادة إسناد طلبك لسائق متاح.",
    orderId,
  });
  res.json({
    ok: true,
    decision,
    messageAr:
      decision === "ACCEPTED"
        ? "تم قبول الطلب، يمكنك الآن بدء مراحل التوصيل"
        : "تم رفض الطلب وإعادته للعمليات لاختيار سائق آخر",
  });
});
