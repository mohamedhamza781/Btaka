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

  await prisma.merchant.upsert({
    where: { email: "store@example.test" },
    update: keep ? {} : { passwordHash: merchantHash },
    create: {
      id: "merch_1",
      name: "متجر العائلة",
      email: "store@example.test",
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

  await prisma.courier.upsert({
    where: { phone: "0500000003" },
    update: keep ? {} : { passwordHash: courierHash },
    create: {
      id: "drv_1",
      name: "أحمد خالد",
      phone: "0500000003",
      passwordHash: courierHash,
      zone: "غزة",
      vehicleType: "CAR",
      maxWeightKg: 100,
      isActive: true,
      isAvailable: true,
    },
  });

  await prisma.staffUser.upsert({
    where: { email: "ops@example.test" },
    update: keep ? {} : { passwordHash: staffHash, permissions: STAFF_PERMISSIONS },
    create: {
      id: "staff_ops",
      email: "ops@example.test",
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
