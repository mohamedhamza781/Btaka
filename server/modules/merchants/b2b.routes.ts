import { Router } from "express";
import { catchAsyncErrors } from "../../shared/http-errors.ts";
import { validate } from "../../shared/validation.ts";
import { b2bSchemas } from "../../shared/schemas.ts";
import {
  createB2BBatch,
  createB2BOrder,
  markOrderReadyForPickup,
  priceParcel,
} from "../merchants/merchant-orders.ts";
import {
  b2bOrders,
  merchantAgreement,
  merchantChats,
  nextId,
  sharedPorts,
} from "../../shared/store.ts";
import { PrismaMerchantRepository } from "../../adapters/prisma/merchant-repository.adapter.ts";
import { PrismaAdminSupportRepository } from "../../adapters/prisma/admin-support-repository.adapter.ts";
import { evaluateIntakeState } from "../operations/intake-window.ts";
import { publishNotification } from "../support/realtime-hub.ts";
import { MemoryOrderRequestStore } from "../../shared/request-dedupe.ts";
import { PrismaOrderRequestStore } from "../../adapters/prisma/order-request-store.adapter.ts";
import { isPaymentConfigured, isUploadedReceipt, PAYMENT_NOT_CONFIGURED, RECEIPT_REQUIRED } from "../payments/review.ts";
import { withoutReceiptImage } from "../payments/receipt-view.ts";
import { storeImage } from "../../adapters/cloudflare/media.ts";
import { PrismaOrderRepository } from "../../adapters/prisma/order-repository.adapter.ts";

export const b2bRouter = catchAsyncErrors(Router());

const useDb = Boolean(process.env.DATABASE_URL);
const prismaMerchant = useDb ? new PrismaMerchantRepository() : null;
const prismaConfigRepo = useDb ? new PrismaAdminSupportRepository() : null;
const prismaOrders = useDb ? new PrismaOrderRepository() : null;
const orderRequests = useDb ? new PrismaOrderRequestStore() : new MemoryOrderRequestStore();

const b2bOrderRepo = {
  async save(o: (typeof b2bOrders)[number]) {
    if (prismaMerchant) {
      await prismaMerchant.save(o);
      return;
    }
    const idx = b2bOrders.findIndex((x) => x.orderId === o.orderId);
    if (idx >= 0) b2bOrders[idx] = o;
    else b2bOrders.push(o);
  },
  async findById(id: string) {
    if (prismaMerchant) {
      return prismaMerchant.findById(id);
    }
    return b2bOrders.find((o) => o.orderId === id) ?? null;
  },
};

b2bRouter.get("/orders", validate(b2bSchemas.list), async (req, res) => {
  const merchantId = String(res.locals.userId);
  if (prismaMerchant) {
    const orders = await prismaMerchant.listByMerchant(merchantId);
    res.json({ ok: true, orders: orders.map(withoutReceiptImage), chats: await prismaMerchant.listMessages(merchantId) });
    return;
  }
  res.json({ ok: true, orders: b2bOrders.map(withoutReceiptImage), chats: merchantChats.filter((c) => c.merchantId === merchantId).map(plain) });
});

/** Ports for creating merchant orders, with stored settings when a database exists. */
async function orderDeps() {
  const cfg = prismaConfigRepo ? await prismaConfigRepo.getOperationsConfig() : null;
  return {
    ...sharedPorts,
    zonePricing: prismaConfigRepo
      ? {
          findFixedFee: (from: string, to: string, serviceType: Parameters<typeof prismaConfigRepo.findFixedZoneFee>[2]) =>
            prismaConfigRepo.findFixedZoneFee(from, to, serviceType),
        }
      : sharedPorts.zonePricing,
    operations: cfg
      ? {
          async isAcceptingOrders() {
            return evaluateIntakeState(cfg);
          },
        }
      : sharedPorts.operations,
    agreements: {
      async findActiveByMerchantId(id: string) {
        if (prismaMerchant) {
          return prismaMerchant.findActiveByMerchantId(id);
        }
        return id === merchantAgreement.merchantId ? merchantAgreement : null;
      },
    },
    orders: b2bOrderRepo,
    adminNotify: { async notifyOrderReadyForPickup() { } },
  };
}

// What to transfer, shown before the merchant uploads the receipt (Story 30).
b2bRouter.post("/quote", validate(b2bSchemas.quote), async (req, res) => {
  const deps = await orderDeps();
  const agreement = await deps.agreements.findActiveByMerchantId(String(res.locals.userId));
  if (!agreement) {
    res.status(400).json({ ok: false, messageAr: "حساب المتجر غير موجود أو غير مفعّل" });
    return;
  }
  const fees: number[] = [];
  for (const delivery of req.body.deliveries) {
    fees.push(await priceParcel(deps, agreement, req.body.pickupAddress, delivery, req.body.serviceType));
  }
  res.json({ ok: true, fees, total: Math.round(fees.reduce((a, b) => a + b, 0) * 100) / 100 });
});

b2bRouter.post("/orders/batch", validate(b2bSchemas.createBatch), async (req, res) => {
  const merchantId = String(res.locals.userId);
  if (!isUploadedReceipt(req.body.receiptUrl)) {
    res.status(400).json(RECEIPT_REQUIRED);
    return;
  }
  if (prismaConfigRepo && !isPaymentConfigured(await prismaConfigRepo.getOperationsConfig(), req.body.paymentMethod)) {
    res.status(503).json(PAYMENT_NOT_CONFIGURED);
    return;
  }
  const claimKey = req.body.requestId ? `b2b:${merchantId}:${req.body.requestId}` : null;
  if (claimKey) {
    const claim = await orderRequests.claim(claimKey);
    if (claim.state === "pending") {
      res.status(409).json({ ok: false, error: "RequestInProgress", messageAr: "طلبك قيد المعالجة، لحظات..." });
      return;
    }
    if (claim.state === "done") {
      const prior = await b2bOrderRepo.findById(claim.orderId);
      if (prior) {
        res.json({ ok: true, duplicate: true, order: withoutReceiptImage(prior), orders: [withoutReceiptImage(prior)] });
        return;
      }
      await orderRequests.release(claimKey);
      await orderRequests.claim(claimKey);
    }
  }
  try {
    const { parcels, ...shared } = req.body;
    const result = await createB2BBatch(
      {
        ...(await orderDeps()),
        async saveAll(orders) {
          if (prismaMerchant) await prismaMerchant.saveAll(orders);
          else b2bOrders.push(...orders);
        },
      },
      {
        ...shared,
        merchantId,
        // One stored image, referenced by every parcel of the batch.
        receiptUrl: prismaMerchant ? await storeImage(shared.receiptUrl, "receipts") : shared.receiptUrl,
        expectedReadyAt: shared.expectedReadyAt ? new Date(shared.expectedReadyAt) : null,
      },
      parcels,
    );
    if (!result.ok) {
      if (claimKey) await orderRequests.release(claimKey);
      res.status(result.error === "OrdersPaused" ? 503 : 400).json(result);
      return;
    }
    const [first] = result.orders;
    if (claimKey) await orderRequests.finish(claimKey, first.orderId);
    for (const channel of ["ops", "admin"] as const) {
      publishNotification({
        channel,
        eventType: "NEW_B2B_ORDER",
        titleAr: "طلبات جديدة من متجر",
        bodyAr: `وصلت ${result.orders.length} طرود بإشعار دفع واحد بانتظار المراجعة.`,
        orderId: first.orderId,
        trackingNumber: first.trackingNumber,
      });
    }
    const orders = result.orders.map(withoutReceiptImage);
    res.status(201).json({ ok: true, order: orders[0], orders });
  } catch (error) {
    if (claimKey) await orderRequests.release(claimKey);
    throw error;
  }
});

b2bRouter.post("/orders", validate(b2bSchemas.create), async (req, res) => {
  const merchantId = String(res.locals.userId);
  // A store order carries no transfer: the store settles later and Operations set the delivery fee.
  const prepaid = Boolean(req.body?.paymentMethod);
  if (prepaid && !isUploadedReceipt(req.body?.receiptUrl)) {
    res.status(400).json(RECEIPT_REQUIRED);
    return;
  }
  if (prepaid && prismaConfigRepo && !isPaymentConfigured(await prismaConfigRepo.getOperationsConfig(), req.body.paymentMethod)) {
    res.status(503).json(PAYMENT_NOT_CONFIGURED);
    return;
  }
  const claimKey = req.body.requestId ? `b2b:${merchantId}:${req.body.requestId}` : null;
  if (claimKey) {
    const claim = await orderRequests.claim(claimKey);
    if (claim.state === "pending") {
      res.status(409).json({ ok: false, error: "RequestInProgress", messageAr: "طلبك قيد المعالجة، لحظات..." });
      return;
    }
    if (claim.state === "done") {
      const prior = prismaMerchant
        ? await prismaMerchant.findById(claim.orderId)
        : (b2bOrders.find((o) => o.orderId === claim.orderId) ?? null);
      if (prior) {
        res.json({ ok: true, duplicate: true, order: withoutReceiptImage(prior) });
        return;
      }
      await orderRequests.release(claimKey);
      await orderRequests.claim(claimKey);
    }
  }
  try {
    const receiptUrl = !prepaid
      ? null
      : prismaMerchant
        ? await storeImage(req.body.receiptUrl, "receipts")
        : req.body.receiptUrl;
    const cfg = prismaConfigRepo ? await prismaConfigRepo.getOperationsConfig() : null;
    const result = await createB2BOrder(
      {
        ...sharedPorts,
        zonePricing: prismaConfigRepo
          ? {
              findFixedFee: (from, to, serviceType) =>
                prismaConfigRepo.findFixedZoneFee(from, to, serviceType),
            }
          : sharedPorts.zonePricing,
        operations: cfg
          ? {
              async isAcceptingOrders() {
                return evaluateIntakeState(cfg);
              },
            }
          : sharedPorts.operations,
        agreements: {
          async findActiveByMerchantId(id) {
            if (prismaMerchant) {
              return prismaMerchant.findActiveByMerchantId(id);
            }
            return id === merchantAgreement.merchantId ? merchantAgreement : null;
          },
        },
        orders: b2bOrderRepo,
        adminNotify: { async notifyOrderReadyForPickup() { } },
      },
      {
        ...req.body,
        receiptUrl,
        merchantId,
        expectedReadyAt: req.body?.expectedReadyAt
          ? new Date(req.body.expectedReadyAt)
          : null,
      },
    );
    if (!result.ok) {
      if (claimKey) await orderRequests.release(claimKey);
      res.status(result.error === "OrdersPaused" ? 503 : 400).json(result);
      return;
    }
    if (claimKey) await orderRequests.finish(claimKey, result.order.orderId);
    for (const channel of ["ops", "admin"] as const) {
      publishNotification({
        channel,
        eventType: "NEW_B2B_ORDER",
        titleAr: "طلب جديد من متجر",
        bodyAr: prepaid
          ? `وصل طلب (${result.order.trackingNumber}) مع إشعار الدفع بانتظار المراجعة.`
          : `وصل طلب (${result.order.trackingNumber}) بانتظار تحديد سعر التوصيل والموافقة.`,
        orderId: result.order.orderId,
        trackingNumber: result.order.trackingNumber,
      });
    }
    res.status(201).json({ ...result, order: withoutReceiptImage(result.order) });
  } catch (error) {
    if (claimKey) await orderRequests.release(claimKey);
    throw error;
  }
});

b2bRouter.post("/orders/:orderId/ready", validate(b2bSchemas.ready), async (req, res) => {
  const merchantId = String(res.locals.userId);
  const result = await markOrderReadyForPickup(
    {
      orders: b2bOrderRepo,
      adminNotify: { async notifyOrderReadyForPickup() { } },
      clock: sharedPorts.clock,
    },
    merchantId,
    req.params.orderId,
  );
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
});

/** The store uploads its transfer notice for one order, once Operations have priced it. */
b2bRouter.post("/orders/:orderId/payment-notice", validate(b2bSchemas.paymentNotice), async (req, res) => {
  const merchantId = String(res.locals.userId);
  const { paymentMethod, receiptUrl } = req.body as { paymentMethod: "BANK_CARD" | "E_WALLET"; receiptUrl: string };
  const order = await b2bOrderRepo.findById(req.params.orderId);
  if (!order || order.merchantId !== merchantId) {
    res.status(404).json({ ok: false, error: "OrderNotFound", messageAr: "الطلب غير موجود" });
    return;
  }
  if (!isUploadedReceipt(receiptUrl)) {
    res.status(400).json(RECEIPT_REQUIRED);
    return;
  }
  // A returned parcel the store had not paid for is paid against the charge Operations set for the return.
  const returnCharge = order.status === "CANCELLED" && (order.returnCharge ?? 0) > 0 ? Number(order.returnCharge) : null;
  const dueAmount = returnCharge ?? order.feeAmount;
  if (!(dueAmount > 0)) {
    res.status(409).json({
      ok: false,
      error: "FeeNotSet",
      messageAr: "لم يُحدَّد سعر التوصيل بعد، يمكنك رفع الإشعار بعد تحديده",
    });
    return;
  }
  if ((order.status === "CANCELLED" && returnCharge === null) || order.receipt?.status === "CONFIRMED") {
    res.status(409).json({
      ok: false,
      error: "PaymentNoticeClosed",
      messageAr: order.status === "CANCELLED" ? "الطلب ملغى" : "تم تأكيد دفع هذا الطلب مسبقًا",
    });
    return;
  }
  if (prismaConfigRepo && !isPaymentConfigured(await prismaConfigRepo.getOperationsConfig(), paymentMethod)) {
    res.status(503).json(PAYMENT_NOT_CONFIGURED);
    return;
  }
  const stored = prismaMerchant ? await storeImage(receiptUrl, "receipts") : receiptUrl;
  const receipt = {
    transactionId: order.receipt?.transactionId ?? nextId("tx"),
    amount: dueAmount,
    currency: "ILS" as const,
    method: paymentMethod,
    receiptUrl: stored,
    paidAt: sharedPorts.clock.now(),
    status: "PENDING_REVIEW" as const,
  };
  if (prismaMerchant) {
    await prismaMerchant.attachPaymentNotice(order.orderId, receipt);
  } else {
    order.receipt = receipt;
  }
  for (const channel of ["ops", "admin"] as const) {
    publishNotification({
      channel,
      eventType: "B2B_PAYMENT_NOTICE",
      titleAr: "إشعار دفع من متجر",
      bodyAr: `رفع المتجر إشعار تحويل للطلب (${order.trackingNumber}) بانتظار المراجعة.`,
      orderId: order.orderId,
      trackingNumber: order.trackingNumber,
    });
  }
  res.status(201).json({
    ok: true,
    messageAr: "تم رفع إشعار الدفع وهو بانتظار مراجعة العمليات",
    receipt: { ...receipt, receiptUrl: null },
  });
});

// A returned store parcel that was paid: what comes back and where to send it, like a customer's refund.
// The store's settings: its phone and the accounts it is paid on; Operations see them next to the store.
const memoryProfiles = new Map<
  string,
  { phone: string; bankName: string; bankAccountNumber: string; walletNumber: string; addressArea: string; addressDetails: string }
>();
const emptyProfile = { phone: "", bankName: "", bankAccountNumber: "", walletNumber: "", addressArea: "", addressDetails: "" };

b2bRouter.get("/profile", validate({}), async (_req, res) => {
  const merchantId = String(res.locals.userId);
  if (!useDb) {
    res.json({ ok: true, profile: memoryProfiles.get(merchantId) ?? emptyProfile });
    return;
  }
  const m = await prismaMerchant!.profile(merchantId);
  res.json({ ok: true, profile: m ?? emptyProfile });
});

b2bRouter.put("/profile", validate(b2bSchemas.profile), async (req, res) => {
  const merchantId = String(res.locals.userId);
  const clean = (v: unknown) => (typeof v === "string" ? v.trim() : undefined);
  const patch = {
    phone: clean(req.body?.phone),
    bankName: clean(req.body?.bankName),
    bankAccountNumber: clean(req.body?.bankAccountNumber),
    walletNumber: clean(req.body?.walletNumber),
    addressArea: clean(req.body?.addressArea),
    addressDetails: clean(req.body?.addressDetails),
  };
  if (!useDb) {
    const current = memoryProfiles.get(merchantId) ?? emptyProfile;
    const next = { ...current };
    for (const [k, v] of Object.entries(patch)) if (v !== undefined) next[k as keyof typeof next] = v;
    memoryProfiles.set(merchantId, next);
    res.json({ ok: true, profile: next, messageAr: "تم حفظ إعدادات المتجر" });
    return;
  }
  const saved = await prismaMerchant!.updateProfile(merchantId, patch);
  if (!saved) {
    res.status(404).json({ ok: false, messageAr: "المتجر غير موجود" });
    return;
  }
  res.json({ ok: true, profile: saved, messageAr: "تم حفظ إعدادات المتجر" });
});

b2bRouter.get("/orders/:orderId/refund", validate({ params: b2bSchemas.refundAccount.params }), async (req, res) => {
  const order = await b2bOrderRepo.findById(req.params.orderId);
  if (!order || order.merchantId !== String(res.locals.userId)) {
    res.status(404).json({ ok: false, error: "OrderNotFound", messageAr: "الطلب غير موجود" });
    return;
  }
  res.json({ ok: true, refund: prismaOrders ? await prismaOrders.refundFor(req.params.orderId) : null });
});

b2bRouter.post("/orders/:orderId/refund-account", validate(b2bSchemas.refundAccount), async (req, res) => {
  const order = await b2bOrderRepo.findById(req.params.orderId);
  if (!order || order.merchantId !== String(res.locals.userId)) {
    res.status(404).json({ ok: false, error: "OrderNotFound", messageAr: "الطلب غير موجود" });
    return;
  }
  const account = String(req.body?.account ?? "").trim();
  if (!prismaOrders || !(await prismaOrders.setRefundAccount(req.params.orderId, account))) {
    res.status(409).json({ ok: false, messageAr: "لا يوجد مبلغ مسترجع لهذا الطلب، أو تم تحويله بالفعل" });
    return;
  }
  res.json({ ok: true, messageAr: "تم حفظ رقم التحويل، سنحوّل لك المبلغ المستحق" });
});

/**
 * The store asks Operations to cancel an order. Allowed only until a courier accepts it; after that
 * the store must call Operations. Operations decide, so the order stays until they approve.
 */
b2bRouter.post("/orders/:orderId/cancel-request", validate(b2bSchemas.cancelRequest), async (req, res) => {
  const merchantId = String(res.locals.userId);
  const reason = String(req.body?.reason ?? "").trim();
  const order = await b2bOrderRepo.findById(req.params.orderId);
  if (!order || order.merchantId !== merchantId) {
    res.status(404).json({ ok: false, error: "OrderNotFound", messageAr: "الطلب غير موجود" });
    return;
  }
  const supportPhone = prismaConfigRepo ? (await prismaConfigRepo.getOperationsConfig()).supportPhone : "";
  const phoneNote = supportPhone ? ` تواصل مع العمليات: ${supportPhone}` : "";
  const open = ["CREATED", "AWAITING_COURIER_ASSIGNMENT", "COURIER_ASSIGNED"].includes(order.status);
  if (!open || order.courierAccept === "ACCEPTED" || order.opsStatus === "REJECTED") {
    res.status(409).json({
      ok: false,
      error: "NotCancellable",
      supportPhone,
      messageAr: `لا يمكن إلغاء الطلب من التطبيق بعد أن وافق المندوب عليه أو انتهى.${phoneNote}`,
    });
    return;
  }
  if (order.cancelRequest) {
    res.status(409).json({ ok: false, error: "AlreadyRequested", supportPhone, messageAr: "يوجد طلب إلغاء سابق على هذا الطلب" });
    return;
  }
  if (prismaMerchant) {
    if ((await prismaMerchant.requestCancel(order.orderId, merchantId, reason)) === "NOT_ALLOWED") {
      res.status(409).json({
        ok: false,
        error: "NotCancellable",
        supportPhone,
        messageAr: `وافق المندوب على الطلب قبل إرسال الإلغاء.${phoneNote}`,
      });
      return;
    }
  } else {
    order.cancelRequest = "PENDING";
  }
  for (const channel of ["ops", "admin"] as const) {
    publishNotification({
      channel,
      eventType: "CANCEL_REQUESTED",
      titleAr: "طلب إلغاء من متجر",
      bodyAr: `طلب المتجر إلغاء الطلب (${order.trackingNumber}) بانتظار قراركم.${reason ? ` السبب: ${reason}` : ""}`,
      orderId: order.orderId,
      trackingNumber: order.trackingNumber,
    });
  }
  res.status(201).json({ ok: true, messageAr: "تم إرسال طلب الإلغاء إلى العمليات وهو بانتظار قرارهم", supportPhone });
});

/** Messages as the merchant sees them: no photo bytes in the list. */
const plain = (c: (typeof merchantChats)[number]) => ({
  id: c.id,
  sender: c.sender,
  text: c.text,
  at: c.at,
  hasAttachment: Boolean(c.attachment),
});

b2bRouter.post("/chat", validate(b2bSchemas.chat), async (req, res) => {
  const merchantId = String(res.locals.userId);
  const text = String(req.body?.text ?? "").trim();
  const attachment: string | null = req.body?.attachment ?? null;
  if (!text && !attachment) {
    res.status(400).json({ ok: false, messageAr: "يرجى كتابة نص الرسالة أو إرفاق صورة الفاتورة" });
    return;
  }
  const label = text || "📎 فاتورة";
  let message;
  if (prismaMerchant) {
    const stored = attachment ? await storeImage(attachment, "invoices") : null;
    message = await prismaMerchant.addMessage(merchantId, label, stored);
  } else {
    const msg = { id: nextId("chat"), merchantId, sender: "MERCHANT" as const, text: label, attachment, at: new Date() };
    merchantChats.push(msg);
    message = plain(msg);
  }
  for (const channel of ["ops", "admin"] as const) {
    publishNotification({
      channel,
      eventType: "MERCHANT_MESSAGE",
      titleAr: "رسالة من متجر",
      bodyAr: attachment ? "وصلت رسالة مع صورة فاتورة من أحد المتاجر." : "وصلت رسالة جديدة من أحد المتاجر.",
    });
  }
  res.status(201).json({ ok: true, message });
});

b2bRouter.get("/chat/:messageId/attachment", validate(b2bSchemas.chatAttachment), async (req, res) => {
  const merchantId = String(res.locals.userId);
  const attachment = prismaMerchant
    ? await prismaMerchant.getMessageAttachment(req.params.messageId, merchantId)
    : (merchantChats.find((c) => c.id === req.params.messageId && c.merchantId === merchantId)?.attachment ?? null);
  // Someone else's message and a message without a picture look the same to the caller: nothing to show.
  if (!attachment) {
    res.status(404).json({ ok: false, error: "NotFound", messageAr: "لا يوجد مرفق" });
    return;
  }
  res.json({ ok: true, attachment });
});
