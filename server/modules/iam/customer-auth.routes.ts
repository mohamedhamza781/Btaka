import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { prisma } from "../../adapters/prisma/client.ts";
import type { GazaGovernorate } from "../../shared/types.ts";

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
const customerOtpStore = new Map<string, string>();
const resetTokenStore = new Map<string, string>();
const inMemoryCustomers = new Map<string, InMemoryCustomer>();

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

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash || !storedHash.includes(":")) return false;
  const [salt, keyHex] = storedHash.split(":");
  if (!salt || !keyHex) return false;
  const derived = scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== storedBuf.length) return false;
  return timingSafeEqual(derived, storedBuf);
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

export const customerAuthRouter = Router();

customerAuthRouter.post("/check-phone", async (req, res) => {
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
    name: customer?.name ?? null,
  });
});

customerAuthRouter.post("/send-otp", (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  if (!phone) {
    res.status(400).json({
      ok: false,
      error: "InvalidPhone",
      messageAr: "يرجى إدخال رقم هاتف صحيح مبدوءاً بـ 05",
    });
    return;
  }
  const otp = "1234";
  customerOtpStore.set(phone, otp);
  res.json({
    ok: true,
    phone,
    messageAr: "تم إرسال رمز التحقق (OTP) عبر SMS إلى رقم هاتفك",
    devOtp: otp,
  });
});

customerAuthRouter.post("/verify-otp", async (req, res) => {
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

  const expected = customerOtpStore.get(phone);
  if (!expected || otp !== expected) {
    res.status(400).json({
      ok: false,
      error: "InvalidOtp",
      messageAr: "رمز التحقق غير صحيح أو منتهي الصلاحية",
    });
    return;
  }
  customerOtpStore.delete(phone);

  const resetToken = randomBytes(16).toString("hex");
  resetTokenStore.set(phone, resetToken);

  const existing = await findCustomerByPhone(phone);
  const profileComplete = Boolean(existing?.name && existing?.passwordHash);

  res.json({
    ok: true,
    role: "customer",
    phone,
    profileComplete,
    resetToken,
    customer: profileComplete && existing
      ? {
          customerId: existing.customerId,
          phone: existing.phone,
          name: existing.name,
          address: existing.address,
        }
      : null,
  });
});

customerAuthRouter.post("/complete-profile", async (req, res) => {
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
  if (password.length < 6) {
    res.status(400).json({
      ok: false,
      field: "password",
      messageAr: "كلمة المرور يجب أن تكون 6 أحرف على الأقل",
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

  const passwordHash = hashPassword(password);
  resetTokenStore.delete(phone);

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

customerAuthRouter.post("/login-password", async (req, res) => {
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

  const customer = await findCustomerByPhone(phone);
  if (!customer || !verifyPassword(password, customer.passwordHash)) {
    res.status(401).json({
      ok: false,
      error: "InvalidCredentials",
      messageAr: "كلمة المرور غير صحيحة",
    });
    return;
  }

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

customerAuthRouter.post("/reset-password", async (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  const resetToken = String(req.body?.resetToken ?? "");
  const newPassword = String(req.body?.newPassword ?? "");

  if (!phone || !resetToken || resetTokenStore.get(phone) !== resetToken) {
    res.status(400).json({
      ok: false,
      messageAr: "انتهت صلاحية التحقق، يرجى طلب رمز OTP جديد",
    });
    return;
  }
  if (newPassword.length < 6) {
    res.status(400).json({
      ok: false,
      messageAr: "كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل",
    });
    return;
  }

  resetTokenStore.delete(phone);
  const passwordHash = hashPassword(newPassword);

  if (useDb) {
    const customer = await prisma.customer.upsert({
      where: { phone },
      update: { passwordHash },
      create: { phone, name: "عميل بتكه", passwordHash },
    });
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

customerAuthRouter.put("/profile", async (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  const name = String(req.body?.name ?? "").trim();
  const governorate = String(req.body?.governorate ?? "GAZA") as GazaGovernorate;
  const area = String(req.body?.area ?? "").trim();
  const details = String(req.body?.details ?? "").trim();
  const city = String(req.body?.city ?? (governorate === "GAZA" ? "غزة" : governorate)).trim();
  const newPassword = String(req.body?.newPassword ?? "").trim();

  if (!phone) {
    res.status(400).json({ ok: false, messageAr: "رقم الهاتف غير صحيح" });
    return;
  }
  if (name.length < 2) {
    res.status(400).json({ ok: false, messageAr: "يرجى إدخال الاسم الكامل" });
    return;
  }
  if (area.length < 2 || details.length < 3) {
    res.status(400).json({ ok: false, messageAr: "يرجى إدخال المنطقة والعنوان التفصيلي" });
    return;
  }
  if (newPassword && newPassword.length < 6) {
    res.status(400).json({ ok: false, messageAr: "كلمة المرور الجديدة يجب أن تكون 6 أحرف فأكثر" });
    return;
  }

  const passwordHash = newPassword ? hashPassword(newPassword) : undefined;

  if (useDb) {
    const customer = await prisma.customer.upsert({
      where: { phone },
      update: { name, ...(passwordHash ? { passwordHash } : {}) },
      create: { phone, name, ...(passwordHash ? { passwordHash } : {}) },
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
    if (passwordHash) existing.passwordHash = passwordHash;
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

customerAuthRouter.post("/deactivate", async (req, res) => {
  const phone = normalizePhone(req.body?.phone);
  if (!phone) {
    res.status(400).json({ ok: false, messageAr: "رقم الهاتف غير صحيح" });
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
  res.json({ ok: true, messageAr: "تم تعطيل الحساب مؤقتاً" });
});
