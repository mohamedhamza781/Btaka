import express from "express";
import { PrismaAdminSupportRepository } from "./adapters/prisma/admin-support-repository.adapter.ts";
import { prisma } from "./adapters/prisma/client.ts";
import { submitTextComplaint } from "./modules/support/complaints-and-notify.ts";
import { b2cRouter } from "./modules/orders/b2c.routes.ts";
import { b2bRouter } from "./modules/merchants/b2b.routes.ts";
import { courierRouter } from "./modules/dispatch/courier.routes.ts";
import { adminRouter, inMemoryAds } from "./modules/admin/admin.routes.ts";
import { customerAuthRouter } from "./modules/iam/customer-auth.routes.ts";
import {
  listNotificationHistory,
  registerNotificationStream,
  type NotificationChannel,
} from "./modules/support/realtime-hub.ts";
import { complaints, nextId, operationsState } from "./shared/store.ts";

export function createApp() {
  const app = express();
  app.use((req, res, next) => {
    const allowedOrigin = process.env.CORS_ORIGIN || "*";
    res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
    if (req.method === "OPTIONS") {
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use(express.json({ limit: "6mb" }));

  const useDb = Boolean(process.env.DATABASE_URL);
  const prismaSupportRepo = useDb ? new PrismaAdminSupportRepository() : null;

  app.get("/api/notifications/stream", (req, res) => {
    registerNotificationStream(req, res);
  });

  app.get("/api/notifications/history", (req, res) => {
    const channel = String(req.query.channel ?? "customer") as NotificationChannel;
    const targetId =
      typeof req.query.targetId === "string" && req.query.targetId.trim()
        ? req.query.targetId.trim()
        : null;
    res.json({ ok: true, notifications: listNotificationHistory(channel, targetId) });
  });

  app.get("/api/ads", async (_req, res) => {
    if (prismaSupportRepo) {
      const ads = await prismaSupportRepo.listActiveAds();
      res.json({ ok: true, ads });
      return;
    }
    res.json({ ok: true, ads: inMemoryAds });
  });

  app.get("/api/zones", async (_req, res) => {
    if (prismaSupportRepo) {
      const [zones, pricingRules] = await Promise.all([
        prismaSupportRepo.listServiceZones(),
        prismaSupportRepo.listZonePricingRules(),
      ]);
      res.json({
        ok: true,
        zones: zones.filter((z) => z.isActive),
        pricingRules,
      });
      return;
    }
    res.json({
      ok: true,
      zones: [
        { id: "z1", name: "الرمال", governorate: "GAZA", isActive: true },
        { id: "z2", name: "تل الهوا", governorate: "GAZA", isActive: true },
        { id: "z3", name: "الشيخ رضوان", governorate: "GAZA", isActive: true },
        { id: "z4", name: "شمال غزة — جباليا", governorate: "NORTH_GAZA", isActive: true },
        { id: "z5", name: "الوسطى — دير البلح", governorate: "MIDDLE_AREA", isActive: true },
        { id: "z6", name: "خانيونس — البلد", governorate: "KHAN_YUNIS", isActive: true },
        { id: "z7", name: "رفح — وسط البلد", governorate: "RAFAH", isActive: true },
      ],
      pricingRules: [],
    });
  });

  app.get("/api/health", async (_req, res) => {
    if (prismaSupportRepo) {
      const cfg = await prismaSupportRepo.getOperationsConfig();
      res.json({
        ok: true,
        service: "batka-api",
        acceptingOrders: cfg.acceptingOrders,
      });
      return;
    }
    res.json({
      ok: true,
      service: "batka-api",
      acceptingOrders: operationsState.acceptingOrders,
    });
  });

  app.post("/api/auth/login", async (req, res) => {
    const { role, identifier, password } = req.body as {
      role?: string;
      identifier?: string;
      password?: string | null;
    };
    if (!role || !identifier || identifier.trim().length < 4) {
      res.status(400).json({
        ok: false,
        error: "InvalidCredentials",
        messageAr: "يرجى إدخال بيانات الدخول بشكل صحيح",
      });
      return;
    }
    if (role !== "customer" && (!password || password.trim().length < 4)) {
      res.status(400).json({
        ok: false,
        error: "InvalidCredentials",
        messageAr: "كلمة المرور مطلوبة",
      });
      return;
    }

    const normalizedId = identifier.trim();
    if (useDb) {
      if (role === "merchant") {
        const merchant = await prisma.merchant.findFirst({
          where: { email: normalizedId, isActive: true },
        });
        if (!merchant) {
          res.status(401).json({
            ok: false,
            error: "InvalidCredentials",
            messageAr: "بيانات التاجر غير صحيحة أو الحساب معطل",
          });
          return;
        }
        res.json({ ok: true, role, userId: merchant.id, displayName: merchant.name });
        return;
      }
      if (role === "courier") {
        const courier = await prisma.courier.findFirst({
          where: { phone: normalizedId, isActive: true },
        });
        if (!courier) {
          res.status(401).json({
            ok: false,
            error: "InvalidCredentials",
            messageAr: "بيانات المندوب غير صحيحة أو الحساب معطل",
          });
          return;
        }
        res.json({ ok: true, role, userId: courier.id, displayName: courier.name });
        return;
      }
      if (role === "admin" || role === "ops") {
        const staff = await prisma.staffUser.findFirst({
          where: { email: normalizedId.toLowerCase(), isActive: true },
        });
        if (!staff) {
          res.status(401).json({
            ok: false,
            error: "InvalidCredentials",
            messageAr: "بيانات الموظف غير صحيحة أو الحساب معطل",
          });
          return;
        }
        res.json({
          ok: true,
          role,
          userId: staff.id,
          roleName: staff.roleName,
          permissions: staff.permissions,
          displayName: staff.email,
        });
        return;
      }
    }

    res.json({ ok: true, role, displayName: normalizedId });
  });

  app.use("/api/auth/customer", customerAuthRouter);

  app.use("/api/b2c", b2cRouter);
  app.use("/api/b2b", b2bRouter);
  app.use("/api/courier", courierRouter);
  app.use("/api/admin", adminRouter);

  app.post("/api/complaints", async (req, res) => {
    const result = await submitTextComplaint(
      {
        complaints: {
          async save(c) {
            if (prismaSupportRepo) {
              await prismaSupportRepo.save(c);
              return;
            }
            complaints.set(c.complaintId, c);
          },
          async findById(id) {
            if (prismaSupportRepo) {
              return prismaSupportRepo.findById(id);
            }
            return complaints.get(id) ?? null;
          },
        },
        nextId,
        now: () => new Date(),
      },
      req.body,
    );
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.status(201).json(result);
  });

  return app;
}
