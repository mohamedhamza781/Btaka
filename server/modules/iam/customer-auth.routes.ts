import { randomBytes, randomInt } from "node:crypto";
import { Router, type RequestHandler } from "express";
import { rateLimit } from "../../shared/rate-limit.ts";
import { catchAsyncErrors } from "../../shared/http-errors.ts";
import { validate } from "../../shared/validation.ts";
import { customerSchemas } from "../../shared/schemas.ts";
import { prisma } from "../../adapters/prisma/client.ts";
import { presentImage, removeImage, storeImage } from "../../adapters/cloudflare/media.ts";
import type { GazaGovernorate } from "../../shared/types.ts";
import { smsSender } from "../sms/sms-sender.ts";
import { keyValue } from "../../shared/key-value.ts";
import { clearLoginAttempts, takeAttempt, takeLoginAttempt } from "./login-limiter.ts";
import { clientAddress } from "../../shared/client-address.ts";
import { hashPassword, MIN_CUSTOMER_PASSWORD_LENGTH, verifyPassword } from "./passwords.ts";
import { CUSTOMER_RENEW_AFTER_MS, isProduction, readSession, startSession, unauthorized } from "./session.ts";
import { revokeAccountSessions } from "./session-revocation.ts";

interface InMemoryCustomer {
  customerId: string;
  phone: string;
  name: string | null;
  passwordHash: string | null;
  address: {
    governorate: GazaGovernorate;
    city: string;
    area: string;
    details: string;
  } | null;
}

const useDb = Boolean(process.env.DATABASE_URL);
const OTP_TTL_MS = 5 * 60_000;
const RESET_TTL_MS = 15 * 60_000;
const inMemoryCustomers = new Map<string, InMemoryCustomer>();
const inMemoryAvatars = new Map<string, string>();

function normalizePhone(raw: unknown): string | null {
  const digits = String(raw ?? "").replace(/\D/g, "");
  const withoutCountry = digits.startsWith("970")
    ? digits.slice(3)
    : digits.startsWith("972")
      ? digits.slice(3)
      : digits;
  const local = withoutCountry.startsWith("0")
    ? withoutCountry
    : `0${withoutCountry}`;
  if (!/^05\d{8}$/.test(local)) {
    return null;
  }
  return local;
}

async function findCustomerByPhone(phone: string) {
  if (useDb) {
    const row = await prisma.customer.findUnique({
      where: { phone },
      include: { addresses: { where: { isDefault: true }, take: 1 } },
    });
    if (!row) return null;
    return {
      customerId: row.id,
      phone: row.phone,
      name: row.name,
      passwordHash: row.passwordHash,
      isActive: row.isActive,
      address: row.addresses[0]
        ? {
            governorate: row.addresses[0].governorate as GazaGovernorate,
            city: row.addresses[0].city,
            area: row.addresses[0].area,
            details: row.addresses[0].details,
          }
        : null,
    };
  }
  return inMemoryCustomers.get(phone) ?? null;
}

const requireCustomer: RequestHandler = (req, res, next) => {
  if (!readSession(req, "customer")) {
    unauthorized(res);
    return;
  }
  next();
};

export const customerAuthRouter = catchAsyncErrors(Router());

customerAuthRouter.post("/check-phone", rateLimit(60, 60_000), validate(customerSchemas.checkPhone), async (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  if (!phone) {
    res.status(400).json({
      ok: false,
      error: "InvalidPhone",
      messageAr: "أدخل رقم الجوال الصحيح للمتابعة مبدوءاً بـ 05",
    });
    return;
  }

  const customer = await findCustomerByPhone(phone);
  const hasPassword = Boolean(customer?.passwordHash);
  const profileComplete = Boolean(customer?.name && hasPassword);

  res.json({
    ok: true,
    phone,
    registered: profileComplete,
    hasPassword,
  });
});

customerAuthRouter.post("/send-otp", rateLimit(5, 15 * 60_000, (req) => String(req.body?.phone)), validate(customerSchemas.sendOtp), async (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  if (!phone) {
    res.status(400).json({
      ok: false,
      error: "InvalidPhone",
      messageAr: "يرجى إدخال رقم هاتف صحيح مبدوءاً بـ 05",
    });
    return;
  }
  // The SMS code proves who owns a number when registering or resetting a password; it never signs anyone in.
  if (req.body?.purpose === "login") {
    res.status(400).json({ ok: false, error: "OtpLoginDisabled", messageAr: "الدخول بالرمز غير متاح، استخدم كلمة المرور" });
    return;
  }
  const sms = smsSender();
  if (sms) {
    const code = String(randomInt(1000, 10_000));
    if (!(await sms.send(phone, `رمز التحقق الخاص بك في بتكه: ${code}`))) {
      res.status(502).json({ ok: false, error: "SmsFailed", messageAr: "تعذر إرسال الرسالة، حاول مجدداً" });
      return;
    }
    await keyValue.set(`otp:${phone}`, code, OTP_TTL_MS);
    res.json({ ok: true, phone, messageAr: "تم إرسال رمز التحقق (OTP) عبر SMS إلى رقم هاتفك" });
    return;
  }
  // Without an SMS provider the fixed demo code must never protect real accounts (AC 7.7).
  if (isProduction() && process.env.ALLOW_DEMO_OTP !== "true") {
    res.status(503).json({
      ok: false,
      error: "OtpUnavailable",
      messageAr: "خدمة رمز التحقق غير مفعلة حالياً",
    });
    return;
  }
  const otp = "1234";
  await keyValue.set(`otp:${phone}`, otp, OTP_TTL_MS);
  res.json({
    ok: true,
    phone,
    messageAr: "تم إرسال رمز التحقق (OTP) عبر SMS إلى رقم هاتفك",
    devOtp: otp,
  });
});

customerAuthRouter.post("/verify-otp", validate(customerSchemas.verifyOtp), async (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  const otp = String(req.body?.otp ?? "").trim();
  if (!phone) {
    res.status(400).json({
      ok: false,
      error: "InvalidPhone",
      messageAr: "رقم الهاتف غير صحيح",
    });
    return;
  }

  if (!(await takeAttempt(`otp:${phone}`))) {
    res.status(429).json({ ok: false, messageAr: "محاولات كثيرة، يرجى المحاولة بعد 15 دقيقة" });
    return;
  }
  if (!otp || !(await keyValue.takeIfEquals(`otp:${phone}`, otp))) {
    res.status(400).json({
      ok: false,
      error: "InvalidOtp",
      messageAr: "رمز التحقق غير صحيح أو منتهي الصلاحية",
    });
    return;
  }

  const resetToken = randomBytes(16).toString("hex");
  await keyValue.set(`reset:${phone}`, resetToken, RESET_TTL_MS);

  const existing = await findCustomerByPhone(phone);
  const profileComplete = Boolean(existing?.name && existing?.passwordHash);

  // No session here: a verified code only unlocks registering or choosing a new password.
  res.json({
    ok: true,
    role: "customer",
    phone,
    profileComplete,
    resetToken,
    customer: null,
  });
});

customerAuthRouter.post("/complete-profile", validate(customerSchemas.completeProfile), async (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  const name = String(req.body?.name ?? "").trim();
  const password = String(req.body?.password ?? "");
  const governorate = String(req.body?.governorate ?? "GAZA") as GazaGovernorate;
  const area = String(req.body?.area ?? "").trim();
  const details = String(req.body?.details ?? "").trim();
  const city = String(req.body?.city ?? (governorate === "GAZA" ? "غزة" : governorate)).trim();

  if (!phone) {
    res.status(400).json({ ok: false, field: "phone", messageAr: "رقم الهاتف غير صحيح" });
    return;
  }
  if (name.length < 2) {
    res.status(400).json({ ok: false, field: "name", messageAr: "يرجى إدخال الاسم الكامل" });
    return;
  }
  if (password.length < MIN_CUSTOMER_PASSWORD_LENGTH) {
    res.status(400).json({
      ok: false,
      field: "password",
      messageAr: "كلمة المرور يجب أن تكون 8 أحرف على الأقل",
    });
    return;
  }
  if (area.length < 2) {
    res.status(400).json({ ok: false, field: "area", messageAr: "يرجى تحديد المنطقة أو الحي" });
    return;
  }
  if (details.length < 3) {
    res.status(400).json({ ok: false, field: "details", messageAr: "يرجى إدخال العنوان التفصيلي" });
    return;
  }

  const resetToken = String(req.body?.resetToken ?? "");
  if (!resetToken || !(await keyValue.takeIfEquals(`reset:${phone}`, resetToken))) {
    res.status(401).json({
      ok: false,
      field: "general",
      messageAr: "انتهت صلاحية التحقق، يرجى طلب رمز OTP جديد",
    });
    return;
  }
  const passwordHash = hashPassword(password);

  if (useDb) {
    const customer = await prisma.customer.upsert({
      where: { phone },
      update: { name, passwordHash },
      create: { phone, name, passwordHash },
    });
    await prisma.savedAddress.updateMany({
      where: { customerId: customer.id },
      data: { isDefault: false },
    });
    await prisma.savedAddress.create({
      data: {
        customerId: customer.id,
        label: "العنوان الرئيسي",
        governorate,
        city,
        area,
        neighborhood: area,
        details,
        isDefault: true,
      },
    });
    startSession(res, "customer", customer.id);
    res.json({
      ok: true,
      role: "customer",
      customer: {
        customerId: customer.id,
        phone: customer.phone,
        name: customer.name,
        address: { governorate, city, area, details },
      },
    });
    return;
  }

  const record: InMemoryCustomer = {
    customerId: inMemoryCustomers.get(phone)?.customerId ?? `cust_${Date.now()}`,
    phone,
    name,
    passwordHash,
    address: { governorate, city, area, details },
  };
  inMemoryCustomers.set(phone, record);

  startSession(res, "customer", record.customerId);
  res.json({
    ok: true,
    role: "customer",
    customer: {
      customerId: record.customerId,
      phone: record.phone,
      name: record.name,
      address: record.address,
    },
  });
});

customerAuthRouter.post("/login-password", validate(customerSchemas.loginPassword), async (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  const password = String(req.body?.password ?? "");
  if (!phone) {
    res.status(400).json({ ok: false, messageAr: "رقم الهاتف غير صحيح" });
    return;
  }
  if (!password) {
    res.status(400).json({ ok: false, messageAr: "يرجى إدخال كلمة المرور" });
    return;
  }

  const account = `customer:${phone}`;
  const address = clientAddress(req);
  if (!(await takeLoginAttempt(account, address))) {
    res.status(429).json({ ok: false, messageAr: "محاولات كثيرة، يرجى المحاولة بعد 15 دقيقة" });
    return;
  }
  const customer = await findCustomerByPhone(phone);
  const inactive = customer !== null && "isActive" in customer && !customer.isActive;
  if (!customer || inactive || !verifyPassword(password, customer.passwordHash)) {
    res.status(401).json({
      ok: false,
      error: "InvalidCredentials",
      messageAr: "كلمة المرور غير صحيحة",
    });
    return;
  }

  await clearLoginAttempts(account, address);
  startSession(res, "customer", customer.customerId);
  res.json({
    ok: true,
    role: "customer",
    customer: {
      customerId: customer.customerId,
      phone: customer.phone,
      name: customer.name,
      address: customer.address,
    },
  });
});

customerAuthRouter.post("/reset-password", validate(customerSchemas.resetPassword), async (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  const resetToken = String(req.body?.resetToken ?? "");
  const newPassword = String(req.body?.newPassword ?? "");

  // The password is checked first so a rejected one does not spend the token.
  if (phone && newPassword.length < MIN_CUSTOMER_PASSWORD_LENGTH) {
    res.status(400).json({
      ok: false,
      messageAr: "كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل",
    });
    return;
  }

  if (!phone || !resetToken || !(await keyValue.takeIfEquals(`reset:${phone}`, resetToken))) {
    res.status(400).json({
      ok: false,
      messageAr: "انتهت صلاحية التحقق، يرجى طلب رمز OTP جديد",
    });
    return;
  }
  const passwordHash = hashPassword(newPassword);

  if (useDb) {
    const customer = await prisma.customer.upsert({
      where: { phone },
      update: { passwordHash },
      create: { phone, name: "عميل بتكه", passwordHash },
    });
    await revokeAccountSessions("customer", customer.id);
    startSession(res, "customer", customer.id);
    res.json({
      ok: true,
      role: "customer",
      customer: {
        customerId: customer.id,
        phone: customer.phone,
        name: customer.name,
      },
    });
    return;
  }

  const existing = inMemoryCustomers.get(phone);
  if (!existing) {
    res.status(404).json({ ok: false, messageAr: "الحساب غير موجود" });
    return;
  }
  existing.passwordHash = passwordHash;
  await revokeAccountSessions("customer", existing.customerId);
  startSession(res, "customer", existing.customerId);
  res.json({
    ok: true,
    role: "customer",
    customer: {
      customerId: existing.customerId,
      phone: existing.phone,
      name: existing.name,
      address: existing.address,
    },
  });
});

async function sessionPhone(customerId: string): Promise<string | null> {
  if (useDb) {
    const row = await prisma.customer.findUnique({ where: { id: customerId } });
    return row?.isActive ? row.phone : null;
  }
  return [...inMemoryCustomers.values()].find((c) => c.customerId === customerId)?.phone ?? null;
}

customerAuthRouter.get("/session", validate(), async (req, res) => {
  const session = readSession(req, "customer");
  if (!session || !(await sessionPhone(session.sub))) {
    unauthorized(res);
    return;
  }
  // Opening the app renews the session (a revoked cookie never reaches this point), so it never lapses in use.
  if (Date.now() - session.iat > CUSTOMER_RENEW_AFTER_MS) startSession(res, "customer", session.sub);
  res.json({ ok: true });
});

customerAuthRouter.put("/profile", requireCustomer, validate(customerSchemas.profile), async (req, res) => {
  const session = readSession(req, "customer");
  const phone = session ? await sessionPhone(session.sub) : null;
  if (!phone) {
    unauthorized(res);
    return;
  }
  const name = String(req.body?.name ?? "").trim();
  const governorate = String(req.body?.governorate ?? "GAZA") as GazaGovernorate;
  const area = String(req.body?.area ?? "").trim();
  const details = String(req.body?.details ?? "").trim();
  const city = String(req.body?.city ?? (governorate === "GAZA" ? "غزة" : governorate)).trim();
  const newPassword = String(req.body?.newPassword ?? "").trim();

  if (name.length < 2) {
    res.status(400).json({ ok: false, messageAr: "يرجى إدخال الاسم الكامل" });
    return;
  }
  if (area.length < 2 || details.length < 3) {
    res.status(400).json({ ok: false, messageAr: "يرجى إدخال المنطقة والعنوان التفصيلي" });
    return;
  }
  if (newPassword && newPassword.length < MIN_CUSTOMER_PASSWORD_LENGTH) {
    res.status(400).json({ ok: false, messageAr: "كلمة المرور الجديدة يجب أن تكون 8 أحرف فأكثر" });
    return;
  }

  const passwordHash = newPassword ? hashPassword(newPassword) : undefined;

  if (useDb) {
    const customer = await prisma.customer.upsert({
      where: { phone },
      update: { name, ...(passwordHash ? { passwordHash } : {}) },
      create: { phone, name, ...(passwordHash ? { passwordHash } : {}) },
    });
    if (passwordHash) {
      await revokeAccountSessions("customer", customer.id);
      startSession(res, "customer", customer.id);
    }
    await prisma.savedAddress.updateMany({
      where: { customerId: customer.id },
      data: { isDefault: false },
    });
    await prisma.savedAddress.create({
      data: {
        customerId: customer.id,
        label: "العنوان الرئيسي",
        governorate,
        city,
        area,
        neighborhood: area,
        details,
        isDefault: true,
      },
    });
    res.json({
      ok: true,
      customer: {
        customerId: customer.id,
        phone: customer.phone,
        name: customer.name,
        address: { governorate, city, area, details },
      },
    });
    return;
  }

  const existing = inMemoryCustomers.get(phone);
  if (existing) {
    existing.name = name;
    if (passwordHash) {
      existing.passwordHash = passwordHash;
      await revokeAccountSessions("customer", existing.customerId);
      startSession(res, "customer", existing.customerId);
    }
    existing.address = { governorate, city, area, details };
    res.json({
      ok: true,
      customer: {
        customerId: existing.customerId,
        phone: existing.phone,
        name: existing.name,
        address: existing.address,
      },
    });
    return;
  }
  res.status(404).json({ ok: false, messageAr: "الحساب غير موجود" });
});

/** The signed-in customer's stored photo, and a way to replace it. */
async function avatarOf(customerId: string): Promise<string | null> {
  if (!useDb) return inMemoryAvatars.get(customerId) ?? null;
  const row = await prisma.customer.findUnique({ where: { id: customerId }, select: { avatarUrl: true } });
  return row?.avatarUrl ?? null;
}

async function setAvatar(customerId: string, stored: string | null): Promise<void> {
  const previous = await avatarOf(customerId);
  if (useDb) await prisma.customer.update({ where: { id: customerId }, data: { avatarUrl: stored } });
  else if (stored) inMemoryAvatars.set(customerId, stored);
  else inMemoryAvatars.delete(customerId);
  if (previous !== stored) await removeImage(previous);
}

customerAuthRouter.get("/avatar", requireCustomer, validate(), async (req, res) => {
  const session = readSession(req, "customer");
  res.json({ ok: true, url: presentImage(await avatarOf(session!.sub)) });
});

customerAuthRouter.put(
  "/avatar",
  rateLimit(10, 60_000),
  requireCustomer,
  validate(customerSchemas.avatar),
  async (req, res) => {
    const session = readSession(req, "customer");
    if (!session || !(await sessionPhone(session.sub))) {
      unauthorized(res);
      return;
    }
    const image = String(req.body.image);
    // Without a database there is nowhere durable to keep an R2 address.
    const stored = image ? (useDb ? await storeImage(image, "avatars") : image) : null;
    await setAvatar(session.sub, stored);
    res.json({ ok: true, url: presentImage(stored) });
  },
);

customerAuthRouter.post("/deactivate", requireCustomer, validate(customerSchemas.deactivate), async (req, res) => {
  const session = readSession(req, "customer");
  const phone = session ? await sessionPhone(session.sub) : null;
  if (!phone) {
    unauthorized(res);
    return;
  }
  if (useDb) {
    await prisma.customer.updateMany({
      where: { phone },
      data: { isActive: false },
    });
  } else {
    inMemoryCustomers.delete(phone);
  }
  if (session) {
    await setAvatar(session.sub, null);
    await revokeAccountSessions("customer", session.sub);
  }
  res.json({ ok: true, messageAr: "تم تعطيل الحساب مؤقتاً" });
});
