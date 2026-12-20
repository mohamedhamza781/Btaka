import { Prisma } from "@prisma/client";
import { prisma } from "./client.ts";
import {
  evaluateDiscount,
  type DiscountCode,
  type DiscountKind,
  type DiscountRepository,
  type NewDiscountCode,
} from "../../modules/pricing/discounts.ts";

type Row = Omit<DiscountCode, "kind"> & { kind: string };
const toCode = (row: Row): DiscountCode => ({ ...row, kind: row.kind as DiscountKind });

export class PrismaDiscountRepository implements DiscountRepository {
  async create(input: NewDiscountCode): Promise<DiscountCode | null> {
    try {
      return toCode(await prisma.discountCode.create({ data: input }));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return null;
      throw error;
    }
  }

  async list(): Promise<DiscountCode[]> {
    return (await prisma.discountCode.findMany({ orderBy: { createdAt: "desc" }, take: 200 })).map(toCode);
  }

  async findByCode(code: string): Promise<DiscountCode | null> {
    const row = await prisma.discountCode.findUnique({ where: { code } });
    return row && toCode(row);
  }

  async setActive(id: string, isActive: boolean): Promise<DiscountCode | null> {
    const { count } = await prisma.discountCode.updateMany({ where: { id }, data: { isActive } });
    if (count === 0) return null;
    const row = await prisma.discountCode.findUnique({ where: { id } });
    return row && toCode(row);
  }

  async usesBy(codeId: string, customerKey: string): Promise<number> {
    return prisma.discountRedemption.count({ where: { codeId, customerKey } });
  }

  async reserve(input: { code: string; customerKey: string; orderId: string; fee: number; now: Date }) {
    try {
      // Serializable: two orders cannot both take the last use of a code.
      return await prisma.$transaction(
        async (tx) => {
          const row = await tx.discountCode.findUnique({ where: { code: input.code } });
          const used = row
            ? await tx.discountRedemption.count({ where: { codeId: row.id, customerKey: input.customerKey } })
            : 0;
          const result = evaluateDiscount(row && toCode(row), input.fee, input.now, used);
          if (!result.ok || !row) return result.ok ? { ok: false as const, reason: "Unknown" as const } : result;
          await tx.discountCode.update({ where: { id: row.id }, data: { usedCount: { increment: 1 } } });
          await tx.discountRedemption.create({
            data: { codeId: row.id, customerKey: input.customerKey, orderId: input.orderId, amount: result.amount },
          });
          return result;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
        return { ok: false as const, reason: "Exhausted" as const };
      }
      throw error;
    }
  }

  async release(orderId: string): Promise<void> {
    await prisma.$transaction(async (tx) => {
      const row = await tx.discountRedemption.findUnique({ where: { orderId } });
      if (!row) return;
      await tx.discountRedemption.delete({ where: { orderId } });
      await tx.discountCode.updateMany({ where: { id: row.codeId, usedCount: { gt: 0 } }, data: { usedCount: { decrement: 1 } } });
    });
  }
}
