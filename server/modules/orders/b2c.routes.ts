import { Router } from "express";
import {
  confirmAndPayB2COrder,
  lookupGuestOrder,
  quoteB2COrder,
} from "../orders/create-b2c-order.ts";
import { b2cOrders, operationsState, ratings, sharedPorts } from "../../shared/store.ts";
import { PrismaOrderRepository } from "../../adapters/prisma/order-repository.adapter.ts";
import { PrismaAdminSupportRepository } from "../../adapters/prisma/admin-support-repository.adapter.ts";
import { publishNotification } from "../support/realtime-hub.ts";
import { evaluateIntakeState } from "../operations/intake-window.ts";

export const b2cRouter = Router();

const useDb = Boolean(process.env.DATABASE_URL);
const prismaRepo = useDb ? new PrismaOrderRepository() : null;
const prismaConfigRepo = useDb ? new PrismaAdminSupportRepository() : null;

async function getLiveB2CPorts() {
  if (!prismaConfigRepo) {
    return { ...sharedPorts, orders: orderRepo };
  }
  const cfg = await prismaConfigRepo.getOperationsConfig();
  return {
    ...sharedPorts,
    orders: orderRepo,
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

b2cRouter.get("/orders", async (req, res) => {
  const customerId = typeof req.query.customerId === "string" ? req.query.customerId : undefined;
  const phone = typeof req.query.phone === "string" ? req.query.phone : undefined;
  if (prismaRepo) {
    const orders = await prismaRepo.listRecent(10, { customerId, phone });
    res.json({ ok: true, orders });
    return;
  }
  const filtered =
    customerId || phone
      ? b2cOrders.filter(
          (o) =>
            (customerId && o.customerId === customerId) ||
            (phone && o.sender.phone === phone),
        )
      : b2cOrders;
  res.json({ ok: true, orders: filtered.slice(0, 10) });
});

b2cRouter.post("/quote", async (req, res) => {
  const ports = await getLiveB2CPorts();
  const result = await quoteB2COrder(ports, req.body);
  if (!result.ok) {
    res.status(result.error === "OrdersPaused" ? 503 : 400).json(result);
    return;
  }
  if (prismaConfigRepo) {
    const fromArea = String(req.body?.sender?.address?.area ?? "");
    const toArea = String(req.body?.recipient?.address?.area ?? "");
    const svc = req.body?.serviceType === "EXPRESS" ? "EXPRESS" : "STANDARD";
    const fixed = await prismaConfigRepo.findFixedZoneFee(fromArea, toArea, svc);
    if (fixed !== null) {
      res.json({
        ...result,
        quote: { ...result.quote, feeAmount: fixed, fixedZonePricing: true },
      });
      return;
    }
  }
  res.json(result);
});

b2cRouter.post("/orders", async (req, res) => {
  const ports = await getLiveB2CPorts();
  const fixed = prismaConfigRepo
    ? await prismaConfigRepo.findFixedZoneFee(
        String(req.body?.sender?.address?.area ?? ""),
        String(req.body?.recipient?.address?.area ?? ""),
        req.body?.serviceType === "EXPRESS" ? "EXPRESS" : "STANDARD",
      )
    : null;
  const result = await confirmAndPayB2COrder(ports, req.body);
  if (!result.ok) {
    res.status(result.error === "OrdersPaused" ? 503 : 400).json(result);
    return;
  }
  if (fixed !== null && result.order) {
    result.order.quote.feeAmount = fixed;
    await orderRepo.save(result.order);
  }
  if (result.order) {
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
  }
  res.status(201).json(result);
});

b2cRouter.get("/track", async (req, res) => {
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
      timeline: result.order.timeline,
      feeAmount: result.order.quote.feeAmount,
      receipt: result.order.receipt,
      sender: result.order.sender,
      recipient: result.order.recipient,
      createdAt: result.order.createdAt,
      opsStatus: meta?.opsStatus ?? "PENDING",
      opsNote: meta?.opsNote ?? null,
      courierAccept: meta?.courierAccept ?? "NONE",
      failureReason: meta?.failureReason ?? null,
    },
  });
});

b2cRouter.post("/orders/:orderId/cancel", async (req, res) => {
  if (prismaRepo) {
    const out = await prismaRepo.cancelByCustomer(req.params.orderId);
    if (!out.found) {
      res.status(404).json({ ok: false, messageAr: "الطلب غير موجود" });
      return;
    }
    if (out.mode === "LOCKED_AFTER_APPROVAL") {
      res.status(400).json({
        ok: false,
        messageAr: "لا يمكن إلغاء الطلب بعد موافقة الإدارة عليه",
      });
      return;
    }
    if (out.mode === "QUEUED_FOR_ADMIN") {
      res.json({
        ok: true,
        mode: "QUEUED_FOR_ADMIN",
        messageAr: "تم رفع طلب الإلغاء لمراجعة الإدارة",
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
  ord.timeline.push({ status: "CANCELLED", occurredAt: new Date(), note: "Cancelled by customer" });
  res.json({ ok: true, mode: "APPLIED_DIRECTLY", order: ord });
});

b2cRouter.post("/orders/:orderId/rate", (req, res) => {
  const stars = Number(req.body?.stars ?? 0);
  const comment = String(req.body?.comment ?? "");
  if (stars < 1 || stars > 5) {
    res.status(400).json({ ok: false, messageAr: "التقييم يجب أن يكون من 1 إلى 5 نجوم" });
    return;
  }
  ratings.push({ orderId: req.params.orderId, stars, comment, at: new Date() });
  res.status(201).json({ ok: true, messageAr: "شكراً لتقييمك!" });
});

b2cRouter.get("/payment-settings", async (_req, res) => {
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
        paymentNoteAr: cfg.paymentNoteAr,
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
