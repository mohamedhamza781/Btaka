import { Router } from "express";
import { catchAsyncErrors } from "../../shared/http-errors.ts";
import { validate } from "../../shared/validation.ts";
import { b2bSchemas } from "../../shared/schemas.ts";
import {
  createB2BOrder,
  markOrderReadyForPickup,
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
import { isUploadedReceipt, RECEIPT_REQUIRED } from "../payments/review.ts";
import { withoutReceiptImage } from "../payments/receipt-view.ts";
import { storeReceiptImage } from "../../adapters/cloudflare/images.ts";

export const b2bRouter = catchAsyncErrors(Router());

const useDb = Boolean(process.env.DATABASE_URL);
const prismaMerchant = useDb ? new PrismaMerchantRepository() : null;
const prismaConfigRepo = useDb ? new PrismaAdminSupportRepository() : null;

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
  res.json({ ok: true, orders: b2bOrders.map(withoutReceiptImage), chats: merchantChats.filter((c) => c.merchantId === merchantId) });
});

b2bRouter.post("/orders", validate(b2bSchemas.create), async (req, res) => {
  const merchantId = String(res.locals.userId);
  if (!isUploadedReceipt(req.body?.receiptUrl)) {
    res.status(400).json(RECEIPT_REQUIRED);
    return;
  }
  const receiptUrl = prismaMerchant
    ? await storeReceiptImage(req.body.receiptUrl)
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
    res.status(result.error === "OrdersPaused" ? 503 : 400).json(result);
    return;
  }
  res.status(201).json({ ...result, order: withoutReceiptImage(result.order) });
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

b2bRouter.post("/chat", validate(b2bSchemas.chat), async (req, res) => {
  const merchantId = String(res.locals.userId);
  const text = String(req.body?.text ?? "").trim();
  if (!text) {
    res.status(400).json({ ok: false, messageAr: "يرجى كتابة نص الرسالة" });
    return;
  }
  if (prismaMerchant) {
    res.status(201).json({ ok: true, message: await prismaMerchant.addMessage(merchantId, text) });
    return;
  }
  const msg = { id: nextId("chat"), merchantId, sender: "MERCHANT" as const, text, at: new Date() };
  merchantChats.push(msg);
  res.status(201).json({ ok: true, message: msg });
});
