import { Router, type RequestHandler } from "express";
import { rateLimit } from "../../shared/rate-limit.ts";
import { catchAsyncErrors } from "../../shared/http-errors.ts";
import { validate } from "../../shared/validation.ts";
import { b2cSchemas } from "../../shared/schemas.ts";
import { prisma } from "../../adapters/prisma/client.ts";
import { readSession, unauthorized } from "../iam/session.ts";
import {
  confirmAndPayB2COrder,
  lookupGuestOrder,
  quoteB2COrder,
} from "../orders/create-b2c-order.ts";
import { b2cOrders, operationsState, ratings, sharedPorts } from "../../shared/store.ts";
import { PrismaOrderRepository } from "../../adapters/prisma/order-repository.adapter.ts";
import { PrismaAdminSupportRepository } from "../../adapters/prisma/admin-support-repository.adapter.ts";
import { checkAddressChange } from "./address-change.ts";
import { publishNotification } from "../support/realtime-hub.ts";
import { evaluateIntakeState } from "../operations/intake-window.ts";
import { MemoryOrderRequestStore } from "../../shared/request-dedupe.ts";
import { PrismaOrderRequestStore } from "../../adapters/prisma/order-request-store.adapter.ts";
import { isPaymentConfigured, isUploadedReceipt, PAYMENT_NOT_CONFIGURED, RECEIPT_REQUIRED } from "../payments/review.ts";
import { withoutReceiptImage } from "../payments/receipt-view.ts";
import { presentImage, storeImage } from "../../adapters/cloudflare/media.ts";
import { discountRepository } from "../pricing/discount-store.ts";

const requireOwner: RequestHandler<Record<string, string>> = async (req, res, next) => {
  const session = readSession(req, "customer");
  if (!session || !(await ownsOrder(session.sub, String(req.params.orderId)))) {
    unauthorized(res);
    return;
  }
  next();
};

export const b2cRouter = catchAsyncErrors(Router());

/** True when the signed-in customer owns the order (AC 7.5). */
async function ownsOrder(customerId: string, orderId: string): Promise<boolean> {
  if (prismaRepo) {
    return (await prisma.order.findFirst({ where: { id: orderId, customerId } })) !== null;
  }
  return b2cOrders.some((o) => o.orderId === orderId && o.customerId === customerId);
}

const useDb = Boolean(process.env.DATABASE_URL);
const prismaRepo = useDb ? new PrismaOrderRepository() : null;
const prismaConfigRepo = useDb ? new PrismaAdminSupportRepository() : null;
const orderRequests = useDb ? new PrismaOrderRequestStore() : new MemoryOrderRequestStore();

export async function getLiveB2CPorts() {
  if (!prismaConfigRepo) {
    return { ...sharedPorts, orders: orderRepo, discounts: discountRepository };
  }
  const cfg = await prismaConfigRepo.getOperationsConfig();
  return {
    ...sharedPorts,
    orders: orderRepo,
    discounts: discountRepository,
    zonePricing: {
      findFixedFee: (from: string, to: string, serviceType: "STANDARD" | "EXPRESS") =>
        prismaConfigRepo.findFixedZoneFee(from, to, serviceType),
      findPairDistanceKm: (from: string, to: string) =>
        prismaConfigRepo.findPairDistanceKm(from, to),
    },
    operations: {
      async isAcceptingOrders() {
        return evaluateIntakeState(cfg);
      },
    },
    pricingRules: {
      async getActiveB2CRule() {
        return {
          baseFee: cfg.baseFee,
          perKmRate: cfg.perKmRate,
          expressMultiplier: cfg.expressMult,
          minFee: cfg.minFee,
        };
      },
    },
  };
}

const orderRepo = {
  async save(o: (typeof b2cOrders)[number]) {
    if (prismaRepo) {
      await prismaRepo.save(o);
      return;
    }
    const idx = b2cOrders.findIndex((x) => x.orderId === o.orderId);
    if (idx >= 0) b2cOrders[idx] = o;
    else b2cOrders.push(o);
  },
  async findByTrackingNumber(tn: string) {
    if (prismaRepo) {
      return prismaRepo.findByTrackingNumber(tn);
    }
    return b2cOrders.find((o) => o.trackingNumber === tn) ?? null;
  },
};

/** The order with its owner's rating, so the app asks only once (Story 28). */
function withRating<T extends { orderId: string }>(
  order: T,
  stored: ReadonlyArray<{ orderId: string; stars: number; courierStars: number | null }>,
) {
  const found = stored.find((r) => r.orderId === order.orderId);
  return { ...order, rating: found ? { stars: found.stars, courierStars: found.courierStars } : null };
}

b2cRouter.get("/orders", validate(b2cSchemas.list), async (req, res) => {
  const customerId = readSession(req, "customer")?.sub;
  if (!customerId) {
    res.json({ ok: true, orders: [] });
    return;
  }
  if (prismaRepo) {
    const orders = await prismaRepo.listRecent(10, { customerId });
    const stored = await prisma.orderRating.findMany({
      where: { orderId: { in: orders.map((o) => o.orderId) } },
    });
    res.json({ ok: true, orders: orders.map((o) => withRating(withoutReceiptImage(o), stored)) });
    return;
  }
  const filtered = b2cOrders.filter((o) => o.customerId === customerId);
  res.json({ ok: true, orders: filtered.slice(0, 10).map((o) => withRating(withoutReceiptImage(o), ratings)) });
});

b2cRouter.post("/quote", rateLimit(60, 60_000), validate(b2cSchemas.quote), async (req, res) => {
  const ports = await getLiveB2CPorts();
  const customerId = readSession(req, "customer")?.sub ?? null;
  const result = await quoteB2COrder(ports, { ...req.body, customerId });
  if (!result.ok) {
    res.status(result.error === "OrdersPaused" ? 503 : 400).json(result);
    return;
  }
  res.json(result);
});

/** The answer for an order that already exists, for a retried request. */
async function existingOrderResponse(orderId: string) {
  let order: (typeof b2cOrders)[number] | null = null;
  if (prismaRepo) {
    const row = await prisma.order.findUnique({ where: { id: orderId }, select: { trackingNumber: true } });
    order = row ? await prismaRepo.findByTrackingNumber(row.trackingNumber) : null;
  } else {
    order = b2cOrders.find((o) => o.orderId === orderId) ?? null;
  }
  if (!order) return null;
  const plain = withoutReceiptImage(order);
  return { ok: true, duplicate: true, order: plain, receipt: plain.receipt };
}

b2cRouter.post("/orders", rateLimit(30, 60_000), validate(b2cSchemas.create), async (req, res) => {
  const customerId = readSession(req, "customer")?.sub ?? null;
  if (!isUploadedReceipt(req.body?.receiptUrl)) {
    res.status(400).json(RECEIPT_REQUIRED);
    return;
  }
  if (prismaConfigRepo && !isPaymentConfigured(await prismaConfigRepo.getOperationsConfig(), req.body.paymentMethod)) {
    res.status(503).json(PAYMENT_NOT_CONFIGURED);
    return;
  }
  const claimKey = req.body.requestId ? `b2c:${customerId ?? "guest"}:${req.body.requestId}` : null;
  if (claimKey) {
    const claim = await orderRequests.claim(claimKey);
    if (claim.state === "pending") {
      res.status(409).json({ ok: false, error: "RequestInProgress", messageAr: "طلبك قيد المعالجة، لحظات..." });
      return;
    }
    if (claim.state === "done") {
      const prior = await existingOrderResponse(claim.orderId);
      if (prior) {
        res.json(prior);
        return;
      }
      await orderRequests.release(claimKey);
      await orderRequests.claim(claimKey);
    }
  }
  try {
    const receiptUrl = prismaRepo
      ? await storeImage(req.body.receiptUrl, "receipts")
      : req.body.receiptUrl;
    req.body = { ...req.body, customerId, isGuest: !customerId, receiptUrl };
    const ports = await getLiveB2CPorts();
    const result = await confirmAndPayB2COrder(ports, req.body);
    if (!result.ok) {
      if (claimKey) await orderRequests.release(claimKey);
      res.status(result.error === "OrdersPaused" ? 503 : 400).json(result);
      return;
    }
    if (claimKey) await orderRequests.finish(claimKey, result.order.orderId);
    for (const channel of ["ops", "admin"] as const) {
      publishNotification({
        channel,
        eventType: "NEW_B2C_ORDER",
        titleAr: "طلب طرد جديد من الزبون",
        bodyAr: `وصل طلب جديد (${result.order.trackingNumber}) بانتظار المراجعة والموافقة.`,
        orderId: result.order.orderId,
        trackingNumber: result.order.trackingNumber,
      });
    }
    const order = withoutReceiptImage(result.order);
    res.status(201).json({ ...result, order, receipt: order.receipt });
  } catch (error) {
    if (claimKey) await orderRequests.release(claimKey);
    throw error;
  }
});

b2cRouter.get("/track", rateLimit(60, 60_000), validate(b2cSchemas.track), async (req, res) => {
  const trackingNumber = String(req.query.trackingNumber ?? "");
  const phone = String(req.query.phone ?? "");
  const result = await lookupGuestOrder({ orders: orderRepo }, { trackingNumber, phone });
  if (!result.ok) {
    res.status(404).json(result);
    return;
  }
  const meta = prismaRepo ? await prismaRepo.getApprovalMeta(result.order.orderId) : null;
  res.json({
    ok: true,
    order: {
      orderId: result.order.orderId,
      trackingNumber: result.order.trackingNumber,
      parcelBrief: result.order.parcelBrief,
      status: result.order.status,
      courierDisplayName: result.order.assignedCourierName,
      courierPhone: meta?.courierPhone ?? null,
      courierAvatar: result.order.assignedCourierAvatar ?? null,
      courierVehicle: result.order.assignedCourierVehicle ?? null,
      timeline: result.order.timeline,
      feeAmount: result.order.quote.feeAmount,
      receipt: withoutReceiptImage(result.order).receipt,
      sender: result.order.sender,
      recipient: result.order.recipient,
      createdAt: result.order.createdAt,
      opsStatus: meta?.opsStatus ?? "PENDING",
      opsNote: meta?.opsNote ?? null,
      courierAccept: meta?.courierAccept ?? "NONE",
      failureReason: meta?.failureReason ?? null,
      cancelRequest: meta?.cancelRequest ?? null,
      sortingStage: meta?.sortingStage ?? null,
      serviceType: result.order.serviceType,
      etaMinutes: result.order.etaMinutes ?? null,
      etaSetAt: result.order.etaSetAt ?? null,
    },
  });
});

b2cRouter.get("/orders/:orderId/refund", requireOwner, validate({ params: b2cSchemas.refundAccount.params }), async (req, res) => {
  res.json({ ok: true, refund: prismaRepo ? await prismaRepo.refundFor(req.params.orderId) : null });
});

b2cRouter.post("/orders/:orderId/refund-account", requireOwner, validate(b2cSchemas.refundAccount), async (req, res) => {
  const account = String(req.body?.account ?? "").trim();
  if (!prismaRepo || !(await prismaRepo.setRefundAccount(req.params.orderId, account))) {
    res.status(409).json({ ok: false, messageAr: "لا يوجد مبلغ مسترجع لهذا الطلب، أو تم تحويله بالفعل" });
    return;
  }
  res.json({ ok: true, messageAr: "تم حفظ رقم التحويل، سنحوّل لك المبلغ المستحق" });
});

b2cRouter.post("/orders/:orderId/cancel", requireOwner, validate(b2cSchemas.cancel), async (req, res) => {
  if (prismaRepo) {
    const out = await prismaRepo.cancelByCustomer(req.params.orderId);
    if (!out.found) {
      res.status(404).json({ ok: false, messageAr: "الطلب غير موجود" });
      return;
    }
    if (out.mode === "NOT_CANCELLABLE") {
      const phone = prismaConfigRepo ? (await prismaConfigRepo.getOperationsConfig()).supportPhone : "";
      res.status(400).json({
        ok: false,
        messageAr: `لا يمكن إلغاء الطلب من التطبيق بعد أن صار المندوب في الطريق إليك، أو يوجد طلب إلغاء سابق عليه${
          phone ? `. للإلغاء اتصل بالدعم الفني: ${phone}` : ""
        }`,
      });
      return;
    }
    if (out.mode === "CANCEL_REQUESTED") {
      for (const channel of ["ops", "admin"] as const) {
        publishNotification({
          channel,
          eventType: "CANCEL_REQUESTED",
          titleAr: "طلب إلغاء من زبون",
          bodyAr: "يوجد طلب إلغاء بانتظار قراركم.",
          orderId: req.params.orderId,
        });
      }
      res.json({
        ok: true,
        mode: "QUEUED_FOR_ADMIN",
        messageAr: "تم رفع طلب الإلغاء لمراجعة العمليات",
      });
      return;
    }
    res.json({ ok: true, mode: "APPLIED_DIRECTLY" });
    return;
  }

  const ord = b2cOrders.find((o) => o.orderId === req.params.orderId);
  if (!ord) {
    res.status(404).json({ ok: false, messageAr: "الطلب غير موجود" });
    return;
  }
  if (ord.status !== "AWAITING_COURIER_ASSIGNMENT" && ord.status !== "CREATED") {
    res.json({
      ok: true,
      mode: "QUEUED_FOR_ADMIN",
      messageAr: "تم رفع طلب الإلغاء لمراجعة الإدارة",
    });
    return;
  }
  ord.status = "CANCELLED";
  ord.timeline.push({ status: "CANCELLED", occurredAt: new Date(), note: "تم إلغاء الطلب من قِبل العميل" });
  await discountRepository.release(ord.orderId);
  res.json({ ok: true, mode: "APPLIED_DIRECTLY", order: ord });
});

/** The stored order of either mode, with the Operations approval state. */
async function loadForAddressChange(orderId: string) {
  if (prismaRepo) {
    const row = await prisma.order.findUnique({
      where: { id: orderId },
      select: { trackingNumber: true, opsStatus: true },
    });
    const order = row ? await prismaRepo.findByTrackingNumber(row.trackingNumber) : null;
    return order && row ? { order, opsStatus: row.opsStatus } : null;
  }
  const order = b2cOrders.find((o) => o.orderId === orderId);
  if (!order) return null;
  return { order, opsStatus: (order as { opsStatus?: string }).opsStatus ?? "PENDING" };
}

const ADDRESS_REFUSALS = {
  TooLate: "لا يمكن تعديل العنوان بعد موافقة العمليات على الطلب",
  FeeWouldChange: "المنطقة الجديدة تغيّر أجرة التوصيل. ألغِ الطلب وأنشئ طلباً جديداً",
};

type AddressInput = { governorate: string; area: string; details: string };

/** The new address of one end; the old neighborhood belongs to the old area. */
function movedAddress<T extends { area: string; neighborhood?: string; governorate: string; details: string }>(
  old: T,
  next: AddressInput,
): T {
  return {
    ...old,
    governorate: next.governorate as T["governorate"],
    area: next.area,
    details: next.details,
    neighborhood: next.area === old.area ? old.neighborhood : "",
  };
}

b2cRouter.post("/orders/:orderId/address", requireOwner, validate(b2cSchemas.changeAddress), async (req, res) => {
  const found = await loadForAddressChange(req.params.orderId);
  if (!found) {
    res.status(404).json({ ok: false, messageAr: "الطلب غير موجود" });
    return;
  }
  const { order, opsStatus } = found;
  const { pickup, ...delivery } = req.body as AddressInput & { pickup?: AddressInput };
  const sender = pickup
    ? { ...order.sender, address: movedAddress(order.sender.address, pickup) }
    : order.sender;
  const recipient = { ...order.recipient, address: movedAddress(order.recipient.address, delivery) };
  const areas = (from: string, to: string) => `${from}|${to}`;
  const oldAreas = areas(order.sender.address.area, order.recipient.address.area);
  const newAreas = areas(sender.address.area, recipient.address.area);

  let newFee: number | null = null;
  if (newAreas !== oldAreas) {
    // The same quoting as a new order, ignoring the intake window.
    const ports = await getLiveB2CPorts();
    const quoted = await quoteB2COrder(
      {
        ...ports,
        operations: { isAcceptingOrders: async () => ({ accepting: true, pauseMessageAr: "", pauseMessageEn: "" }) },
      },
      {
        sender,
        recipient,
        parcelBrief: order.parcelBrief,
        serviceType: order.serviceType,
        scheduleType: "IMMEDIATE",
      },
    );
    newFee = quoted.ok ? quoted.quote.feeAmount : null;
  }

  const check = checkAddressChange(
    { status: order.status, opsStatus, feeAmount: order.quote.feeAmount, area: oldAreas },
    newAreas,
    newFee,
  );
  const applied =
    check.ok &&
    (prismaRepo
      ? await prismaRepo.changeAddresses(order.orderId, { sender: sender.address, recipient: recipient.address })
      : true);
  if (!check.ok || !applied) {
    const error = check.ok ? "TooLate" : check.error;
    res.status(409).json({ ok: false, error, messageAr: ADDRESS_REFUSALS[error] });
    return;
  }
  if (!prismaRepo) Object.assign(order, { sender, recipient });
  for (const channel of ["ops", "admin"] as const) {
    publishNotification({
      channel,
      eventType: "ADDRESS_CHANGED",
      titleAr: "تعديل عنوان طلب",
      bodyAr: `عدّل الزبون عنوان الطلب (${order.trackingNumber}).`,
      orderId: order.orderId,
      trackingNumber: order.trackingNumber,
    });
  }
  res.json({ ok: true, messageAr: "تم تعديل العنوان" });
});

b2cRouter.post("/orders/:orderId/rate", requireOwner, validate(b2cSchemas.rate), async (req, res) => {
  const stars = Number(req.body?.stars ?? 0);
  const comment = String(req.body?.comment ?? "");
  const courierStars = req.body?.courierStars === undefined ? null : Number(req.body.courierStars);
  if ([stars, courierStars ?? stars].some((n) => n < 1 || n > 5)) {
    res.status(400).json({ ok: false, messageAr: "التقييم يجب أن يكون من 1 إلى 5 نجوم" });
    return;
  }
  const rated = prismaRepo
    ? await prisma.order.findUnique({ where: { id: req.params.orderId }, select: { status: true } })
    : b2cOrders.find((o) => o.orderId === req.params.orderId);
  if (rated?.status !== "DELIVERED") {
    res.status(409).json({ ok: false, messageAr: "يمكن التقييم بعد تسليم الطرد" });
    return;
  }
  if (prismaRepo) {
    const data = {
      stars: Math.round(stars),
      courierStars: courierStars === null ? null : Math.round(courierStars),
      comment,
    };
    await prisma.orderRating.upsert({
      where: { orderId: req.params.orderId },
      update: data,
      create: { orderId: req.params.orderId, ...data },
    });
  } else {
    const entry = { orderId: req.params.orderId, stars, courierStars, comment, at: new Date() };
    const index = ratings.findIndex((r) => r.orderId === entry.orderId);
    if (index < 0) ratings.push(entry);
    else ratings[index] = entry;
  }
  res.status(201).json({ ok: true, messageAr: "شكراً لتقييمك!" });
});

b2cRouter.get("/payment-settings", validate(), async (_req, res) => {
  if (prismaConfigRepo) {
    const cfg = await prismaConfigRepo.getOperationsConfig();
    const intake = evaluateIntakeState(cfg);
    res.json({
      ok: true,
      intake: {
        ...intake,
        acceptingOrders: cfg.acceptingOrders,
        blackoutEnabled: cfg.blackoutEnabled,
        blackoutStart: cfg.blackoutStart,
        blackoutEnd: cfg.blackoutEnd,
      },
      paymentSettings: {
        paymentBeneficiary: cfg.paymentBeneficiary,
        bankName: cfg.bankName,
        bankAccountNumber: cfg.bankAccountNumber,
        walletName: cfg.walletName,
        walletNumber: cfg.walletNumber,
        supportPhone: cfg.supportPhone,
        paymentNoteAr: cfg.paymentNoteAr,
        paymentQr: presentImage(cfg.paymentQr) ?? "",
        bankTransferEnabled: cfg.bankTransferEnabled,
        eWalletEnabled: cfg.eWalletEnabled,
      },
      pricingRule: {
        baseFee: cfg.baseFee,
        perKmRate: cfg.perKmRate,
        expressMultiplier: cfg.expressMult,
        minimumFee: cfg.minFee,
      },
    });
    return;
  }
  res.json({
    ok: true,
    intake: {
      ...evaluateIntakeState(operationsState),
      acceptingOrders: operationsState.acceptingOrders,
      blackoutEnabled: operationsState.blackoutEnabled,
      blackoutStart: operationsState.blackoutStart,
      blackoutEnd: operationsState.blackoutEnd,
    },
    paymentSettings: operationsState.paymentSettings,
    pricingRule: operationsState.pricingRule,
  });
});
