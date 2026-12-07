import { PrismaOrderRepository } from "../adapters/prisma/order-repository.adapter.ts";
import { PrismaMerchantRepository } from "../adapters/prisma/merchant-repository.adapter.ts";
import { PrismaDispatchRepository } from "../adapters/prisma/dispatch-repository.adapter.ts";
import { PrismaAdminSupportRepository } from "../adapters/prisma/admin-support-repository.adapter.ts";

/**
 * Instantiates the PostgreSQL/Prisma adapter set implementing all Batka
 * Hexagonal Ports. Activate via USE_PRISMA=true with DATABASE_URL configured.
 */
export function createPrismaAdapters() {
  const orders = new PrismaOrderRepository();
  const merchants = new PrismaMerchantRepository();
  const dispatch = new PrismaDispatchRepository();
  const adminSupport = new PrismaAdminSupportRepository();

  return {
    orders,
    agreements: merchants,
    b2bOrders: merchants,
    couriers: dispatch,
    courierTasks: dispatch,
    idempotency: dispatch,
    courierRequests: dispatch,
    auditLog: adminSupport,
    complaints: adminSupport,
  };
}
