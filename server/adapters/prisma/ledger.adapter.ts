import { commissionRatio } from "../../modules/finance/commission.ts";
import { Prisma } from "@prisma/client";
import { prisma, type Tx } from "./client.ts";
import { presentImage } from "../cloudflare/media.ts";
import {
  activeDeductionTotal,
  checkPayout,
  netEarnings,
  round2,
  type Deduction,
  type DeductionReason,
  type LedgerRepository,
  type NewDeduction,
  type NewPayout,
  type PartyType,
  type Payout,
  type PayoutResult,
} from "../../modules/finance/ledger.ts";
import { merchantSettlementOwed, summarizeOrders } from "../../modules/admin/order-totals.ts";
import { legFeeTotals } from "./leg-fees.ts";
import { groupOrders } from "./order-groups.ts";

async function owed(tx: Tx, partyType: PartyType, partyId: string): Promise<number> {
  const groups = await groupOrders(tx, partyType === "COURIER" ? { courierId: partyId } : { merchantId: partyId });
  const config = await tx.operationsConfig.findUnique({ where: { id: "singleton" } });
  const legs = partyType === "COURIER" ? await legFeeTotals(tx, { courierId: partyId }) : undefined;
  const totals = summarizeOrders(groups, commissionRatio(config?.driverCommissionPct), legs);
  if (partyType === "MERCHANT") {
    const agreement = await tx.merchantAgreement.findUnique({
      where: { merchantId: partyId },
      select: { settlementMode: true },
    });
    return merchantSettlementOwed(totals.merchants.get(partyId), agreement?.settlementMode);
  }
  const deductions = await tx.courierDeduction.findMany({
    where: { courierId: partyId, voidedAt: null },
    select: { amount: true, voidedAt: true },
  });
  return netEarnings(totals.couriers.get(partyId)?.earned ?? 0, activeDeductionTotal(deductions));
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

  async deduct(input: NewDeduction): Promise<Deduction> {
    const { trackingNumber, parcelBrief, ...data } = input;
    const row = await prisma.courierDeduction.create({ data });
    return toDeduction(row, { trackingNumber, parcelBrief });
  }

  async voidDeduction(id: string, by: string): Promise<Deduction | null> {
    // Conditional update: two staff members cannot both void the same entry.
    const { count } = await prisma.courierDeduction.updateMany({
      where: { id, voidedAt: null },
      data: { voidedAt: new Date(), voidedBy: by },
    });
    if (count === 0) return null;
    const row = await prisma.courierDeduction.findUnique({ where: { id }, include: { order: true } });
    return row && toDeduction(row, row.order);
  }

  async deductions(courierId: string): Promise<Deduction[]> {
    const rows = await prisma.courierDeduction.findMany({
      where: { courierId },
      include: { order: { select: { trackingNumber: true, parcelBrief: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return rows.map((row) => toDeduction(row, row.order));
  }

  async deductedByCourier(): Promise<Map<string, number>> {
    const rows = await prisma.courierDeduction.groupBy({
      by: ["courierId"],
      where: { voidedAt: null },
      _sum: { amount: true },
    });
    return new Map(rows.map((r) => [r.courierId, Number(r._sum.amount ?? 0)]));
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
    receiptUrl: presentImage(row.receiptUrl ?? null) ?? null,
    recordedBy: row.recordedBy,
    createdAt: row.createdAt,
  };
}

function toDeduction(
  row: {
    id: string;
    courierId: string;
    orderId: string;
    amount: number;
    reason: string;
    note: string;
    recordedBy: string;
    createdAt: Date;
    voidedAt: Date | null;
    voidedBy: string | null;
  },
  order: { trackingNumber: string; parcelBrief: string },
): Deduction {
  return {
    id: row.id,
    courierId: row.courierId,
    orderId: row.orderId,
    trackingNumber: order.trackingNumber,
    parcelBrief: order.parcelBrief,
    amount: row.amount,
    reason: row.reason as DeductionReason,
    note: row.note,
    recordedBy: row.recordedBy,
    createdAt: row.createdAt,
    voidedAt: row.voidedAt,
    voidedBy: row.voidedBy,
  };
}
