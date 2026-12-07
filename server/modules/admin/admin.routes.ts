import { Router } from "express";
import { PrismaAdminSupportRepository } from "../../adapters/prisma/admin-support-repository.adapter.ts";
import { publishNotification } from "../support/realtime-hub.ts";
import { evaluateIntakeState, isValidTimeHHmm } from "../operations/intake-window.ts";
import {
  approveRefundWithAudit,
  assignCourierWithAudit,
} from "../iam/rbac-audit.ts";
import { adminUpdateComplaint, type ComplaintStatus } from "../support/complaints-and-notify.ts";
import {
  auditEntries,
  b2bOrders,
  b2cOrders,
  complaints,
  couriers,
  nextId,
  operationsState,
} from "../../shared/store.ts";

export const adminRouter = Router();

export const inMemoryAds: Array<{
  id: string;
  title: string;
  imageData: string;
  linkUrl: string | null;
  objectPos: string;
}> = [];

const useDb = Boolean(process.env.DATABASE_URL);
const prismaAdminRepo = useDb ? new PrismaAdminSupportRepository() : null;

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

const opsAdmin = {
  staffId: "staff_ops",
  roleName: "OperationsLead",
  permissions: [
    "dispatch:assign",
    "refund:approve",
    "pricing:edit",
    "support:manage",
    "audit:view",
  ] as const,
};

adminRouter.get("/overview", async (_req, res) => {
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
    orders: b2cOrders,
    couriers,
    complaints: Array.from(complaints.values()),
    auditEntries,
    ads: inMemoryAds,
  });
});

adminRouter.post("/dispatch", async (req, res) => {
  const { orderId, courierId, actorId, driverFee } = req.body as {
    orderId: string;
    courierId: string;
    actorId?: string;
    driverFee?: number;
  };
  const parsedDriverFee =
    driverFee !== undefined && driverFee !== null && Number.isFinite(Number(driverFee))
      ? Number(driverFee)
      : undefined;
  let actor = opsAdmin as {
    staffId: string;
    roleName: string;
    permissions: readonly string[];
  };
  if (actorId && prismaAdminRepo) {
    const found = await prismaAdminRepo.findStaffById(actorId);
    if (!found) {
      res.status(403).json({
        ok: false,
        error: "PermissionDenied",
        messageAr: "حساب الموظف غير نشط أو غير موجود",
      });
      return;
    }
    actor = found;
  }

  const courier = couriers.find((c) => c.courierId === courierId);
  const result = await assignCourierWithAudit(
    {
      audit: auditPort,
      nextAuditId: () => nextId("aud"),
      now: () => new Date(),
      async applyAssign(targetOrderId) {
        if (prismaAdminRepo) {
          await prismaAdminRepo.assignCourier(targetOrderId, courierId, parsedDriverFee);
          return;
        }
        const ord = b2cOrders.find((o) => o.orderId === targetOrderId);
        if (ord && courier) {
          ord.status = "COURIER_ASSIGNED";
          ord.assignedCourierName = courier.name;
          ord.timeline.push({ status: "COURIER_ASSIGNED", occurredAt: new Date() });
        }
      },
    },
    actor as Parameters<typeof assignCourierWithAudit>[1],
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
  publishNotification({
    channel: "courier",
    targetId: courierId,
    eventType: "PARCEL_ASSIGNED",
    titleAr: "طرد جديد مسند إليك",
    bodyAr: `تم إسناد الطرد (${orderId}) إليك — يرجى القبول لبدء التوصيل.`,
    orderId,
  });
  publishNotification({
    channel: "customer",
    eventType: "COURIER_ASSIGNED",
    titleAr: "تم ترشيح سائق لطلبك",
    bodyAr: "تم تعيين سائق لتوصيل طردك وبانتظار تأكيده.",
    orderId,
  });
  res.json(result);
});

adminRouter.get("/staff", async (_req, res) => {
  if (prismaAdminRepo) {
    const staffUsers = await prismaAdminRepo.listStaffUsers();
    res.json({ ok: true, staffUsers });
    return;
  }
  res.json({ ok: true, staffUsers: [opsAdmin] });
});

adminRouter.post("/staff", async (req, res) => {
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const roleName = String(req.body?.roleName ?? "OperationsMonitor").trim();
  const permissions = Array.isArray(req.body?.permissions)
    ? req.body.permissions.map(String)
    : ["dispatch:assign"];
  const shiftStart = typeof req.body?.shiftStart === "string" ? req.body.shiftStart : "08:00";
  const shiftEnd = typeof req.body?.shiftEnd === "string" ? req.body.shiftEnd : "16:00";

  if (!email.includes("@")) {
    res.status(400).json({ ok: false, messageAr: "يرجى إدخال بريد إلكتروني صحيح" });
    return;
  }
  if (prismaAdminRepo) {
    const staff = await prismaAdminRepo.upsertStaffUser({
      email,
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
    staff: { staffId: nextId("staff"), email, roleName, permissions, isActive: true, shiftStart, shiftEnd },
  });
});

adminRouter.patch("/staff/:staffId", async (req, res) => {
  const { staffId } = req.params;
  const permissions = Array.isArray(req.body?.permissions)
    ? req.body.permissions.map(String)
    : undefined;
  const isActive =
    typeof req.body?.isActive === "boolean" ? req.body.isActive : undefined;
  const shiftStart =
    typeof req.body?.shiftStart === "string" ? req.body.shiftStart : undefined;
  const shiftEnd =
    typeof req.body?.shiftEnd === "string" ? req.body.shiftEnd : undefined;

  if (prismaAdminRepo) {
    const staff = await prismaAdminRepo.updateStaffUser(staffId, {
      permissions,
      isActive,
      shiftStart,
      shiftEnd,
    });
    res.json({ ok: true, staff });
    return;
  }
  res.json({ ok: true });
});

adminRouter.post("/refunds", async (req, res) => {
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
    opsAdmin,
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

adminRouter.post("/intake", async (req, res) => {
  const acceptingOrders =
    typeof req.body?.acceptingOrders === "boolean"
      ? req.body.acceptingOrders
      : operationsState.acceptingOrders;
  const pauseMessageAr =
    typeof req.body?.pauseMessageAr === "string" && req.body.pauseMessageAr.trim()
      ? req.body.pauseMessageAr.trim()
      : operationsState.pauseMessageAr;
  const blackoutEnabled =
    typeof req.body?.blackoutEnabled === "boolean"
      ? req.body.blackoutEnabled
      : operationsState.blackoutEnabled;
  const blackoutStart =
    typeof req.body?.blackoutStart === "string"
      ? req.body.blackoutStart.trim()
      : operationsState.blackoutStart;
  const blackoutEnd =
    typeof req.body?.blackoutEnd === "string"
      ? req.body.blackoutEnd.trim()
      : operationsState.blackoutEnd;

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

adminRouter.post("/pricing", async (req, res) => {
  const baseFee = Number(req.body?.baseFee ?? operationsState.pricingRule.baseFee);
  const perKmRate = Number(req.body?.perKmRate ?? operationsState.pricingRule.perKmRate);
  const driverCommissionPct = Number(
    req.body?.driverCommissionPct ?? operationsState.driverCommissionPct,
  );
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

adminRouter.post("/payment-settings", async (req, res) => {
  const input = {
    paymentBeneficiary:
      String(req.body?.paymentBeneficiary ?? operationsState.paymentSettings.paymentBeneficiary).trim() ||
      operationsState.paymentSettings.paymentBeneficiary,
    bankName:
      String(req.body?.bankName ?? operationsState.paymentSettings.bankName).trim() ||
      operationsState.paymentSettings.bankName,
    bankAccountNumber:
      String(req.body?.bankAccountNumber ?? operationsState.paymentSettings.bankAccountNumber).trim() ||
      operationsState.paymentSettings.bankAccountNumber,
    walletName:
      String(req.body?.walletName ?? operationsState.paymentSettings.walletName).trim() ||
      operationsState.paymentSettings.walletName,
    walletNumber:
      String(req.body?.walletNumber ?? operationsState.paymentSettings.walletNumber).trim() ||
      operationsState.paymentSettings.walletNumber,
    paymentNoteAr:
      String(req.body?.paymentNoteAr ?? operationsState.paymentSettings.paymentNoteAr).trim() ||
      operationsState.paymentSettings.paymentNoteAr,
    bankTransferEnabled: req.body?.bankTransferEnabled !== false,
    eWalletEnabled: req.body?.eWalletEnabled !== false,
  };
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
        paymentNoteAr: config.paymentNoteAr,
        bankTransferEnabled: config.bankTransferEnabled,
        eWalletEnabled: config.eWalletEnabled,
      },
    });
    return;
  }

  res.json({ ok: true, paymentSettings: operationsState.paymentSettings });
});

adminRouter.post("/complaints/:complaintId/reply", async (req, res) => {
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

adminRouter.post("/ads", async (req, res) => {
  const title = String(req.body?.title ?? "").trim() || "إعلان بتكه";
  const imageData = String(req.body?.imageData ?? "");
  const linkUrl = req.body?.linkUrl ? String(req.body.linkUrl).trim() : null;
  const objectPos = String(req.body?.objectPos ?? "center");

  if (!imageData.startsWith("data:image/")) {
    res.status(400).json({ ok: false, messageAr: "يرجى اختيار صورة صالحة" });
    return;
  }

  if (prismaAdminRepo) {
    const ad = await prismaAdminRepo.createAd({ title, imageData, linkUrl, objectPos });
    res.status(201).json({ ok: true, ad });
    return;
  }

  const ad = { id: nextId("ad"), title, imageData, linkUrl, objectPos };
  inMemoryAds.unshift(ad);
  res.status(201).json({ ok: true, ad });
});

adminRouter.delete("/ads/:adId", async (req, res) => {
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

adminRouter.post("/couriers", async (req, res) => {
  const name = String(req.body?.name ?? "").trim();
  const phone = String(req.body?.phone ?? "").trim();
  const zone = String(req.body?.zone ?? "غزة").trim();
  const vehicleType = String(req.body?.vehicleType ?? "CAR") as
    | "BICYCLE"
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

  if (prismaAdminRepo) {
    try {
      const courier = await prismaAdminRepo.createCourier({
        name,
        phone,
        zone,
        vehicleType,
        maxWeightKg,
        shiftStart,
        shiftEnd,
      });
      res.status(201).json({ ok: true, courier });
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

adminRouter.patch("/couriers/:courierId/active", async (req, res) => {
  const isActive = Boolean(req.body?.isActive);
  if (prismaAdminRepo) {
    await prismaAdminRepo.toggleCourierActive(req.params.courierId, isActive);
  } else {
    const c = couriers.find((x) => x.courierId === req.params.courierId);
    if (c) c.isActive = isActive;
  }
  res.json({ ok: true, isActive });
});

adminRouter.patch("/couriers/:courierId/shift", async (req, res) => {
  const shiftStart = String(req.body?.shiftStart ?? "08:00");
  const shiftEnd = String(req.body?.shiftEnd ?? "16:00");
  if (prismaAdminRepo) {
    await prismaAdminRepo.updateCourierShift(req.params.courierId, shiftStart, shiftEnd);
  }
  res.json({ ok: true, shiftStart, shiftEnd });
});

adminRouter.post("/merchants", async (req, res) => {
  const name = String(req.body?.name ?? "").trim();
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const baseFee = Number(req.body?.baseFee ?? 8);
  const perKmRate = Number(req.body?.perKmRate ?? 1.5);
  const feePayer = String(req.body?.feePayer ?? "MERCHANT") as
    | "MERCHANT"
    | "CUSTOMER"
    | "SPLIT";

  if (name.length < 2 || !email.includes("@")) {
    res.status(400).json({ ok: false, messageAr: "يرجى إدخال اسم المتجر وبريد إلكتروني صحيح" });
    return;
  }

  if (prismaAdminRepo) {
    try {
      const merchant = await prismaAdminRepo.createMerchant({
        name,
        email,
        baseFee,
        perKmRate,
        feePayer,
      });
      res.status(201).json({ ok: true, merchant });
    } catch {
      res.status(400).json({ ok: false, messageAr: "البريد الإلكتروني مسجل لمتجر آخر" });
    }
    return;
  }

  res.status(201).json({ ok: true, merchant: { merchantId: nextId("merch"), name, email } });
});

adminRouter.patch("/merchants/:merchantId/active", async (req, res) => {
  const isActive = Boolean(req.body?.isActive);
  if (prismaAdminRepo) {
    await prismaAdminRepo.toggleMerchantActive(req.params.merchantId, isActive);
  }
  res.json({ ok: true, isActive });
});

adminRouter.post("/finance/settle-cod", async (req, res) => {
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

adminRouter.post("/finance/approve-payout", async (req, res) => {
  const courierId = String(req.body?.courierId ?? "");
  const amount = Number(req.body?.amount ?? 0);
  if (prismaAdminRepo) {
    await prismaAdminRepo.recordFinancialAction({
      actionType: "DRIVER_PAYOUT_APPROVED",
      targetEntityId: courierId,
      amount,
      note: `اعتماد صرف أرباح السائق بقيمة ${amount} ₪`,
    });
  }
  res.json({ ok: true, messageAr: `تم اعتماد صرف أرباح السائق (${amount} ₪) وتوثيقها في سجل التدقيق` });
});

adminRouter.post("/finance/settle-merchant", async (req, res) => {
  const merchantId = String(req.body?.merchantId ?? "");
  const amount = Number(req.body?.amount ?? 0);
  if (prismaAdminRepo) {
    await prismaAdminRepo.recordFinancialAction({
      actionType: "MERCHANT_SETTLEMENT_COMPLETED",
      targetEntityId: merchantId,
      amount,
      note: `تسوية مستحقات المتجر بقيمة ${amount} ₪`,
    });
  }
  res.json({ ok: true, messageAr: `تمت تسوية مستحقات المتجر (${amount} ₪) وتوثيقها في سجل التدقيق` });
});

adminRouter.post("/orders/:orderId/resolve-issue", async (req, res) => {
  const details = String(req.body?.details ?? "").trim();
  const retryOrder = Boolean(req.body?.retryOrder ?? true);
  if (!details) {
    res.status(400).json({ ok: false, messageAr: "يرجى إدخال تفاصيل العنوان أو الملاحظة" });
    return;
  }
  if (prismaAdminRepo) {
    await prismaAdminRepo.resolveOrderIssue(req.params.orderId, details, retryOrder);
  }
  res.json({ ok: true, messageAr: "تم تحديث العنوان وإعادة جدولة الطرد للتوصيل" });
});

adminRouter.post("/orders/:orderId/return-to-sender", async (req, res) => {
  if (prismaAdminRepo) {
    await prismaAdminRepo.markReturnedToSender(req.params.orderId);
  }
  res.json({ ok: true, messageAr: "تم توثيق إعادة الطرد المرتجع إلى المُرسِل / المتجر" });
});

adminRouter.post("/orders/:orderId/ops-decision", async (req, res) => {
  const decision = req.body?.decision === "REJECTED" ? "REJECTED" : "APPROVED";
  const note = typeof req.body?.note === "string" ? req.body.note.trim() : undefined;
  if (prismaAdminRepo) {
    await prismaAdminRepo.setOpsDecision(req.params.orderId, decision, note);
  }
  publishNotification({
    channel: "customer",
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

adminRouter.post("/zones", async (req, res) => {
  const name = String(req.body?.name ?? "").trim();
  const governorate = String(req.body?.governorate ?? "GAZA") as
    | "NORTH_GAZA"
    | "GAZA"
    | "MIDDLE_AREA"
    | "KHAN_YUNIS"
    | "RAFAH";
  if (name.length < 2) {
    res.status(400).json({ ok: false, messageAr: "يرجى إدخال اسم المنطقة" });
    return;
  }
  if (prismaAdminRepo) {
    try {
      const zone = await prismaAdminRepo.createServiceZone({ name, governorate });
      res.status(201).json({ ok: true, zone });
    } catch {
      res.status(400).json({ ok: false, messageAr: "المنطقة موجودة مسبقاً" });
    }
    return;
  }
  res.status(201).json({ ok: true, zone: { id: nextId("zone"), name, governorate, isActive: true } });
});

adminRouter.patch("/zones/:zoneId", async (req, res) => {
  const isActive = Boolean(req.body?.isActive);
  if (prismaAdminRepo) {
    await prismaAdminRepo.toggleServiceZone(req.params.zoneId, isActive);
  }
  res.json({ ok: true, isActive });
});

adminRouter.delete("/zones/:zoneId", async (req, res) => {
  if (prismaAdminRepo) {
    await prismaAdminRepo.deleteServiceZone(req.params.zoneId);
  }
  res.json({ ok: true });
});

adminRouter.post("/zone-pricing", async (req, res) => {
  const fromZone = String(req.body?.fromZone ?? "").trim();
  const toZone = String(req.body?.toZone ?? "").trim();
  const fixedFee = Number(req.body?.fixedFee ?? 0);
  const expressFee = req.body?.expressFee ? Number(req.body.expressFee) : null;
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
    });
    res.status(201).json({ ok: true, rule });
    return;
  }
  res.status(201).json({ ok: true });
});

adminRouter.delete("/zone-pricing/:ruleId", async (req, res) => {
  if (prismaAdminRepo) {
    await prismaAdminRepo.deleteZonePricingRule(req.params.ruleId);
  }
  res.json({ ok: true });
});
