import { PrismaDiscountRepository } from "../../adapters/prisma/discount.adapter.ts";
import { MemoryDiscountRepository, type DiscountRepository } from "./discounts.ts";

/** One repository shared by the customer checkout and the staff screens. */
export const discountRepository: DiscountRepository = process.env.DATABASE_URL
  ? new PrismaDiscountRepository()
  : new MemoryDiscountRepository();
