import { Router } from "express";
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

export const b2bRouter = Router();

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

b2bRouter.get("/orders", async (req, res) => {
  const merchantId = typeof req.query.merchantId === "string" && req.query.merchantId
    ? req.query.merchantId
    : "merch_1";
  if (prismaMerchant) {
    const orders = await prismaMerchant.listByMerchant(merchantId);
    res.json({ ok: true, orders, chats: merchantChats });
    return;
  }
  res.json({ ok: true, orders: b2bOrders, chats: merchantChats });
});

b2bRouter.post("/orders", async (req, res) => {
  const merchantId = typeof req.body?.merchantId === "string" && req.body.merchantId
    ? req.body.merchantId
    : "merch_1";
  const cfg = prismaConfigRepo ? await prismaConfigRepo.getOperationsConfig() : null;
  const result = await createB2BOrder(
    {
      ...sharedPorts,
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
  res.status(201).json(result);
});

b2bRouter.post("/orders/:orderId/ready", async (req, res) => {
  const merchantId = typeof req.body?.merchantId === "string" && req.body.merchantId
    ? req.body.merchantId
    : "merch_1";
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

b2bRouter.post("/chat", (req, res) => {
  const text = String(req.body?.text ?? "").trim();
  if (!text) {
    res.status(400).json({ ok: false, messageAr: "يرجى كتابة نص الرسالة" });
    return;
  }
  const msg = { id: nextId("chat"), sender: "MERCHANT" as const, text, at: new Date() };
  merchantChats.push(msg);
  res.status(201).json({ ok: true, message: msg });
});
