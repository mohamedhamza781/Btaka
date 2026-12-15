import { prisma } from "../server/adapters/prisma/client.ts";
import { STAFF_PERMISSIONS } from "../server/modules/iam/accounts.ts";
import { hashPassword } from "../server/modules/iam/passwords.ts";

/**
 * Idempotent PostgreSQL seed script for Batka MVP initial operations data.
 * Run via: npx tsx prisma/seed.ts
 */
function seedPassword(name: string): string {
  const value = process.env[name];
  if (value && value.length >= 8) return value;
  if (process.env.NODE_ENV === "production") {
    throw new Error(`${name} (8+ characters) is required to seed in production`);
  }
  return "123456";
}

/** Account names come from the environment so they never live in the repository. */
function seedLogin(name: string, fallback: string): string | null {
  const value = process.env[name]?.trim();
  if (value) return value;
  if (process.env.NODE_ENV !== "production") return fallback;
  process.stderr.write(`${name} is not set: that account is not created.\n`);
  return null;
}

async function main() {
  // Production deploys never overwrite a password that was changed after the first seed.
  const keep = process.env.NODE_ENV === "production";
  const merchantHash = hashPassword(seedPassword("SEED_MERCHANT_PASSWORD"));
  const courierHash = hashPassword(seedPassword("SEED_COURIER_PASSWORD"));
  const staffHash = hashPassword(seedPassword("SEED_ADMIN_PASSWORD"));

  await prisma.operationsConfig.upsert({
    where: { id: "singleton" },
    update: {},
    create: {
      id: "singleton",
      acceptingOrders: true,
      pauseMessageAr: "تم إيقاف استقبال الطلبات مؤقتاً للصيانة",
      baseFee: 10,
      perKmRate: 2,
      expressMult: 1.5,
      minFee: 10,
    },
  });

  const merchantEmail = seedLogin("SEED_MERCHANT_EMAIL", "store@example.test");
  const courierPhone = seedLogin("SEED_COURIER_PHONE", "0500000003");
  const staffEmail = seedLogin("SEED_ADMIN_EMAIL", "ops@example.test");

  if (merchantEmail) await prisma.merchant.upsert({
    where: { email: merchantEmail.toLowerCase() },
    update: keep ? {} : { passwordHash: merchantHash },
    create: {
      id: "merch_1",
      name: "متجر تجريبي",
      email: merchantEmail.toLowerCase(),
      passwordHash: merchantHash,
      isActive: true,
      agreement: {
        create: {
          baseFee: 8,
          perKmRate: 1.5,
          expressMultiplier: 1.5,
          feePayer: "MERCHANT",
          isActive: true,
        },
      },
    },
  });

  if (courierPhone) await prisma.courier.upsert({
    where: { phone: courierPhone },
    update: keep ? {} : { passwordHash: courierHash },
    create: {
      id: "drv_1",
      name: "سائق تجريبي",
      phone: courierPhone,
      passwordHash: courierHash,
      zone: "غزة",
      vehicleType: "CAR",
      maxWeightKg: 100,
      isActive: true,
      isAvailable: true,
    },
  });

  if (staffEmail) await prisma.staffUser.upsert({
    where: { email: staffEmail.toLowerCase() },
    update: keep ? {} : { passwordHash: staffHash, permissions: STAFF_PERMISSIONS },
    create: {
      id: "staff_ops",
      email: staffEmail.toLowerCase(),
      passwordHash: staffHash,
      roleName: "OperationsLead",
      permissions: STAFF_PERMISSIONS,
      isActive: true,
    },
  });

  process.stdout.write("Batka PostgreSQL seed completed.\n");
}

main()
  .catch((err) => {
    process.stderr.write(`Seed failed: ${String(err)}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
