import { prisma } from "../server/adapters/prisma/client.ts";

/**
 * Idempotent PostgreSQL seed script for Batka MVP initial operations data.
 * Run via: npx tsx prisma/seed.ts
 */
async function main() {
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
    update: {},
    create: {
      id: "merch_1",
      name: "متجر العائلة",
      email: "store@example.test",
      passwordHash: "hashed_placeholder",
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
    update: {},
    create: {
      id: "drv_1",
      name: "أحمد خالد",
      phone: "0500000003",
      passwordHash: "hashed_placeholder",
      zone: "غزة",
      vehicleType: "CAR",
      maxWeightKg: 100,
      isActive: true,
      isAvailable: true,
    },
  });

  await prisma.staffUser.upsert({
    where: { email: "ops@example.test" },
    update: {},
    create: {
      id: "staff_ops",
      email: "ops@example.test",
      passwordHash: "hashed_placeholder",
      roleName: "OperationsLead",
      permissions: [
        "dispatch:assign",
        "refund:approve",
        "pricing:edit",
        "support:manage",
        "audit:view",
      ],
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
