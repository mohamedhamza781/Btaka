import { randomUUID } from "node:crypto";
import express from "express";
import helmet from "helmet";
import { rateLimit } from "./shared/rate-limit.ts";
import { appSchemas } from "./shared/schemas.ts";
import { validate } from "./shared/validation.ts";
import { PrismaAdminSupportRepository } from "./adapters/prisma/admin-support-repository.adapter.ts";
import { catchAsyncErrors, errorHandler } from "./shared/http-errors.ts";
import { authenticate, currentStaff, merchantApprovalBlock, findActiveAccount, isActiveAccount, type PortalRole } from "./modules/iam/accounts.ts";
import { hashPassword, MIN_STAFF_PASSWORD_LENGTH } from "./modules/iam/passwords.ts";
import { clearLoginAttempts, takeLoginAttempt } from "./modules/iam/login-limiter.ts";
import { clientAddress } from "./shared/client-address.ts";
import { dropRevokedSessions, revokeSession } from "./modules/iam/session-revocation.ts";
import { PrismaNotificationStore } from "./adapters/prisma/notification-store.adapter.ts";
import { PrismaPushStore } from "./adapters/prisma/push-store.adapter.ts";
import { createWebPushSender } from "./adapters/webpush/sender.ts";
import { isPushEndpoint, pushSubscriptions, usePush } from "./modules/push/push.ts";
import { announceChange } from "./modules/support/announce-change.ts";
import {
  assertSessionConfig,
  CUSTOMER_RENEW_AFTER_MS,
  endSession,
  readSession,
  requireRole,
  startSession,
  unauthorized,
  type SessionRole,
} from "./modules/iam/session.ts";
import { guestCustomerId, submitTextComplaint } from "./modules/support/complaints-and-notify.ts";
import { b2cRouter } from "./modules/orders/b2c.routes.ts";
import { b2bRouter } from "./modules/merchants/b2b.routes.ts";
import { courierRouter } from "./modules/dispatch/courier.routes.ts";
import { adminRouter, inMemoryAds } from "./modules/admin/admin.routes.ts";
import { customerAuthRouter } from "./modules/iam/customer-auth.routes.ts";
import {
  loadNotificationHistory,
  useNotificationStore,
  publishNotification,
  registerNotificationStream,
  type NotificationChannel,
} from "./modules/support/realtime-hub.ts";
import { complaints, nextId, operationsState, serviceZones, zonePairRules } from "./shared/store.ts";

export function createApp() {
  assertSessionConfig();
  const app = catchAsyncErrors(express());
  // Number of reverse proxies in front of the API; decides what `req.ip` is.
  app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS ?? 1));
  app.use((req, res, next) => {
    // The web app reaches the API through the same origin, so production sends no CORS header unless one is configured.
    const allowedOrigin = process.env.CORS_ORIGIN || (process.env.NODE_ENV === "production" ? "" : "*");
    if (allowedOrigin) res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
    if (req.method === "OPTIONS") {
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use(helmet());
  // Correlates a client report with the server log line.
  app.use((_req, res, next) => {
    res.locals.requestId = randomUUID();
    res.setHeader("X-Request-Id", res.locals.requestId);
    next();
  });
  // Only image-carrying routes may send large bodies.
  app.use(
    ["/api/admin/ads", "/api/admin/payment-settings", "/api/b2c/orders", "/api/b2b/orders", "/api/b2b/chat"],
    express.json({ limit: "6mb" }),
  );
  app.use(express.json({ limit: "100kb" }));
  // Signed-out or password-changed sessions must stop working at once (audit item 5).
  app.use("/api", dropRevokedSessions);

  // Any successful change tells the open dashboards to reload (Story 19).
  app.use("/api", (req, res, next) => {
    const reads = req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS";
    if (!reads && !/^\/(auth|notifications)(\/|$)/.test(req.path)) {
      res.on("finish", () => {
        if (res.statusCode < 400) void announceChange(req);
      });
    }
    next();
  });

  const useDb = Boolean(process.env.DATABASE_URL);
  if (useDb) useNotificationStore(new PrismaNotificationStore());
  const pushSender = createWebPushSender();
  usePush({ sender: pushSender, ...(useDb ? { store: new PrismaPushStore() } : {}) });
  const prismaSupportRepo = useDb ? new PrismaAdminSupportRepository() : null;

  /** Returns the notification scope the caller may read, or null (AC 7.3). */
  async function notificationScope(req: express.Request, input: Record<string, unknown> = req.query) {
    const channel = String(input.channel ?? "customer") as NotificationChannel;
    if (channel === "admin" || channel === "ops") {
      const requested = typeof input.targetId === "string" ? input.targetId.trim() : "";
      return (await currentStaff(req)) ? { channel, targetId: requested || null } : null;
    }
    if (channel !== "courier" && channel !== "customer" && channel !== "merchant") return null;
    const session = readSession(req, channel);
    return session ? { channel, targetId: session.sub } : null;
  }

  app.get("/api/notifications/stream", validate(appSchemas.notifications), async (req, res) => {
    const scope = await notificationScope(req);
    if (!scope) {
      unauthorized(res);
      return;
    }
    registerNotificationStream(req, res, scope.channel, scope.targetId);
  });

  app.get("/api/notifications/history", validate(appSchemas.notifications), async (req, res) => {
    const scope = await notificationScope(req);
    if (!scope) {
      unauthorized(res);
      return;
    }
    res.json({ ok: true, notifications: await loadNotificationHistory(scope.channel, scope.targetId) });
  });

  app.get("/api/notifications/push/key", validate(), (_req, res) => {
    res.json({ ok: true, publicKey: pushSender ? process.env.VAPID_PUBLIC_KEY : null });
  });

  app.post(
    "/api/notifications/push/subscribe",
    rateLimit(30, 60_000),
    validate(appSchemas.pushSubscribe),
    async (req, res) => {
      const scope = await notificationScope(req, req.body);
      if (!scope) {
        unauthorized(res);
        return;
      }
      const { endpoint, keys } = req.body as { endpoint: string; keys: { p256dh: string; auth: string } };
      if (!isPushEndpoint(endpoint)) {
        res.status(400).json({ ok: false, error: "UnsupportedPushService" });
        return;
      }
      // Staff are stored under their own id so deactivation can remove them.
      const staff = scope.channel === "admin" || scope.channel === "ops" ? await currentStaff(req) : null;
      await pushSubscriptions().save({
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        channel: scope.channel,
        targetId: staff ? staff.id : scope.targetId,
      });
      res.json({ ok: true });
    },
  );

  app.post("/api/notifications/push/unsubscribe", validate(appSchemas.pushUnsubscribe), async (req, res) => {
    await pushSubscriptions().remove(String(req.body.endpoint));
    res.json({ ok: true });
  });

  app.get("/api/ads", validate(), async (_req, res) => {
    if (prismaSupportRepo) {
      const ads = await prismaSupportRepo.listActiveAds();
      res.json({ ok: true, ads });
      return;
    }
    res.json({ ok: true, ads: inMemoryAds });
  });

  app.get("/api/zones", validate(), async (_req, res) => {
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
      zones: serviceZones.filter((z) => z.isActive),
      pricingRules: zonePairRules,
    });
  });

  app.get("/api/health", validate(), async (_req, res) => {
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

  // Stores sign themselves up; the dashboard approves them before the first login.
  app.post(
    "/api/auth/merchant-register",
    rateLimit(5, 60 * 60_000),
    validate(appSchemas.merchantRegister),
    async (req, res) => {
      const name = String(req.body.name).trim();
      const email = String(req.body.email).trim().toLowerCase();
      const raw = String(req.body.password);
      const phone = String(req.body.phone).trim();
      const optional = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
      if (!/^[0-9+\s-]{7,20}$/.test(phone)) {
        res.status(400).json({ ok: false, messageAr: "يرجى إدخال رقم جوال صحيح للمتجر" });
        return;
      }
      if (name.length < 2 || !/^\S+@\S+\.\S+$/.test(email)) {
        res.status(400).json({ ok: false, messageAr: "يرجى إدخال اسم المتجر وبريد إلكتروني صحيح" });
        return;
      }
      if (raw.length < MIN_STAFF_PASSWORD_LENGTH) {
        res.status(400).json({
          ok: false,
          messageAr: `كلمة المرور يجب أن تكون ${MIN_STAFF_PASSWORD_LENGTH} أحرف على الأقل`,
        });
        return;
      }
      const done = {
        ok: true,
        messageAr: "تم استلام طلب التسجيل، سيتم تفعيل حسابك بعد مراجعة الإدارة",
      };
      if (!prismaSupportRepo) {
        res.status(201).json(done);
        return;
      }
      let created;
      try {
        created = await prismaSupportRepo.createMerchant({
          passwordHash: hashPassword(raw),
          name,
          email,
          baseFee: 8,
          perKmRate: 1.5,
          feePayer: "MERCHANT",
          approvalStatus: "PENDING",
          phone,
          bankName: optional(req.body.bankName),
          bankAccountNumber: optional(req.body.bankAccountNumber),
          walletNumber: optional(req.body.walletNumber),
        });
      } catch {
        res.status(409).json({ ok: false, messageAr: "هذا البريد الإلكتروني مسجل مسبقاً" });
        return;
      }
      // Tell the dashboard (live and as a push) that a store waits for approval.
      publishNotification({
        channel: "admin",
        eventType: "MERCHANT_REGISTRATION_PENDING",
        titleAr: "طلب تسجيل متجر جديد",
        bodyAr: `المتجر «${created.name}» ينتظر موافقتك من قسم إدارة المتاجر.`,
      });
      res.status(201).json(done);
    },
  );

  app.post("/api/auth/login", validate(appSchemas.login), async (req, res) => {
    const role = String(req.body?.role ?? "") as PortalRole;
    const identifier = String(req.body?.identifier ?? "").trim();
    const password = String(req.body?.password ?? "");
    const knownRole = ["merchant", "courier", "admin", "ops"].includes(role);
    if (!knownRole || identifier.length < 4 || !password) {
      res.status(400).json({
        ok: false,
        error: "InvalidCredentials",
        messageAr: "يرجى إدخال بيانات الدخول بشكل صحيح",
      });
      return;
    }
    const attemptKey = `${role}:${identifier.toLowerCase()}`;
    const address = clientAddress(req);
    if (!(await takeLoginAttempt(attemptKey, address))) {
      res.status(429).json({
        ok: false,
        error: "TooManyAttempts",
        messageAr: "محاولات كثيرة، يرجى المحاولة بعد 15 دقيقة",
      });
      return;
    }
    const account = await authenticate(role, identifier, password);
    if (!account && role === "merchant") {
      const block = await merchantApprovalBlock(identifier, password);
      if (block) {
        res.status(403).json({
          ok: false,
          error: block === "PENDING" ? "PendingApproval" : "Rejected",
          messageAr:
            block === "PENDING"
              ? "حساب المتجر قيد المراجعة، سيتم إشعارك فور الموافقة عليه من الإدارة"
              : "تم رفض طلب تسجيل المتجر، يرجى التواصل مع الإدارة",
        });
        return;
      }
    }
    if (!account) {
      res.status(401).json({
        ok: false,
        error: "InvalidCredentials",
        messageAr: "بيانات الدخول غير صحيحة أو الحساب معطل",
      });
      return;
    }
    await clearLoginAttempts(attemptKey, address);
    startSession(res, role, account.id, { remember: req.body?.remember === true });
    res.json({
      ok: true,
      role,
      userId: account.id,
      roleName: account.roleName,
      permissions: account.permissions,
      displayName: account.displayName,
    });
  });

  // Lets a reopened portal confirm its cookie instead of asking for the password again (Story 36).
  app.get("/api/auth/session", validate(appSchemas.sessionCheck), async (req, res) => {
    const role = String(req.query.role) as PortalRole;
    const session = readSession(req, role);
    const account = session ? await findActiveAccount(role, session.sub) : null;
    if (!account) {
      res.status(401).json({ ok: false, error: "Unauthenticated", messageAr: "يرجى تسجيل الدخول للمتابعة" });
      return;
    }
    // A courier stays signed in until they sign out: opening the app renews an ageing session.
    if (role === "courier" && session && Date.now() - session.iat > CUSTOMER_RENEW_AFTER_MS) {
      startSession(res, role, account.id);
    }
    res.json({
      ok: true,
      role,
      userId: account.id,
      roleName: account.roleName,
      permissions: account.permissions,
      displayName: account.displayName,
    });
  });

  app.post("/api/auth/logout", validate(appSchemas.logout), async (req, res) => {
    const role = String(req.body?.role ?? "") as SessionRole;
    if (["customer", "merchant", "courier", "admin", "ops"].includes(role)) {
      await revokeSession(readSession(req, role)?.jti);
      endSession(res, role);
    }
    res.json({ ok: true });
  });

  app.use("/api/auth/customer", customerAuthRouter);

  app.use("/api/b2c", b2cRouter);
  app.use(
    "/api/b2b",
    requireRole("merchant", (id) => isActiveAccount("merchant", id)),
    b2bRouter,
  );
  app.use(
    "/api/courier",
    requireRole("courier", (id) => isActiveAccount("courier", id)),
    courierRouter,
  );
  app.use("/api/admin", adminRouter);

  app.post("/api/complaints", rateLimit(20, 60_000), validate(appSchemas.complaint), async (req, res) => {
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
      {
        ...req.body,
        customerId:
          readSession(req, "customer")?.sub ?? guestCustomerId(req.body?.customerId),
      },
    );
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.status(201).json(result);
  });

  app.use(errorHandler);
  return app;
}
