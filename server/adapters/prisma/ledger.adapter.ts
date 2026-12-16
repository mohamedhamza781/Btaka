import { Prisma } from "@prisma/client";
import { prisma, type Tx } from "./client.ts";
import {
  checkPayout,
  courierOwed,
  merchantOwed,
  round2,
  type LedgerRepository,
  type NewPayout,
  type PartyType,
  type Payout,
  type PayoutResult,
} from "../../modules/finance/ledger.ts";

async function owed(tx: Tx, partyType: PartyType, partyId: string): Promise<number> {
  const rows = await tx.order.findMany({
    where: partyType === "COURIER" ? { courierId: partyId } : { merchantId: partyId },
    select: { status: true, feeAmount: true, driverFee: true, payment: { select: { status: true } } },
  });
  const orders = rows.map((o) => ({
    status: o.status,
    feeAmount: o.feeAmount,
    driverFee: o.driverFee,
    paymentConfirmed: o.payment?.status === "CONFIRMED",
  }));
  if (partyType === "MERCHANT") return merchantOwed(orders);
  const config = await tx.operationsConfig.findUnique({ where: { id: "singleton" } });
  return courierOwed(orders, (config?.driverCommissionPct ?? 75) / 100);
}

export class PrismaLedger implements LedgerRepository {
  async record(input: NewPayout): Promise<PayoutResult> {
    try {
      // Serializable: two clerks paying the same balance cannot both succeed.
      return await prisma.$transaction(
        async (tx): Promise<PayoutResult> => {
          const paid = await tx.payout.findMany({
            where: { partyType: input.partyType, partyId: input.partyId },
            select: { amount: true },
          });
          const check = checkPayout(
            input.amount,
            await owed(tx, input.partyType, input.partyId),
            round2(paid.reduce((sum, p) => sum + p.amount, 0)),
          );
          if (!check.ok) return { ok: false, error: "ExceedsBalance", balance: check.balance };
          const payout = await tx.payout.create({ data: input });
          return { ok: true, payout: toPayout(payout), balanceAfter: check.balanceAfter };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
        return { ok: false, error: "Busy" };
      }
      throw error;
    }
  }

  async list(partyType: PartyType, partyId: string): Promise<Payout[]> {
    const rows = await prisma.payout.findMany({
      where: { partyType, partyId },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return rows.map(toPayout);
  }

  async paidByParty(partyType: PartyType): Promise<Map<string, number>> {
    const rows = await prisma.payout.groupBy({
      by: ["partyId"],
      where: { partyType },
      _sum: { amount: true },
    });
    return new Map(rows.map((r) => [r.partyId, Number(r._sum.amount ?? 0)]));
  }
}

function toPayout(row: Omit<Payout, "amount"> & { amount: number }): Payout {
  return {
    id: row.id,
    partyType: row.partyType,
    partyId: row.partyId,
    amount: row.amount,
    note: row.note,
    recordedBy: row.recordedBy,
    createdAt: row.createdAt,
  };
}
