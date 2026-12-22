/**
 * Payout ledger (Story 21). Entries are only ever added; the balance due is
 * what the orders earned minus what the entries say was paid.
 */
export type PartyType = "COURIER" | "MERCHANT";

export interface Payout {
  id: string;
  partyType: PartyType;
  partyId: string;
  amount: number;
  note: string;
  receiptUrl?: string | null;
  recordedBy: string;
  createdAt: Date;
}

export type NewPayout = Omit<Payout, "id" | "createdAt">;

export type PayoutResult =
  | { ok: true; payout: Payout; balanceAfter: number }
  | { ok: false; error: "ExceedsBalance"; balance: number }
  | { ok: false; error: "Busy" };

export const DEDUCTION_REASONS = ["DAMAGED", "LOST", "OTHER"] as const;
export type DeductionReason = (typeof DEDUCTION_REASONS)[number];
export const MAX_DEDUCTION = 100_000;

/** Money taken from a courier's earnings (Story 35). Entries are voided, never deleted. */
export interface Deduction {
  id: string;
  courierId: string;
  orderId: string;
  trackingNumber: string;
  parcelBrief: string;
  amount: number;
  reason: DeductionReason;
  note: string;
  recordedBy: string;
  createdAt: Date;
  voidedAt: Date | null;
  voidedBy: string | null;
}

export type NewDeduction = Pick<
  Deduction,
  "courierId" | "orderId" | "trackingNumber" | "parcelBrief" | "amount" | "reason" | "note" | "recordedBy"
>;

export interface LedgerRepository {
  /** Checks the balance and stores the entry as one atomic step. */
  record(input: NewPayout): Promise<PayoutResult>;
  list(partyType: PartyType, partyId: string): Promise<Payout[]>;
  paidByParty(partyType: PartyType): Promise<Map<string, number>>;
  /** Stored even when it exceeds the balance: later earnings repay it. */
  deduct(input: NewDeduction): Promise<Deduction>;
  /** True once; false when the entry is unknown or already voided. */
  voidDeduction(id: string, by: string): Promise<Deduction | null>;
  deductions(courierId: string): Promise<Deduction[]>;
  /** Sum of the active (not voided) deductions of every courier. */
  deductedByCourier(): Promise<Map<string, number>>;
}

/** What a courier keeps of the earnings after deductions; may be negative while a debt is open. */
export const netEarnings = (earned: number, deducted: number) => round2(earned - deducted);

export const activeDeductionTotal = (entries: readonly { amount: number; voidedAt: Date | null }[]) =>
  round2(entries.filter((e) => !e.voidedAt).reduce((sum, e) => sum + e.amount, 0));

export interface EarningOrder {
  status: string;
  feeAmount: number;
  driverFee?: number | null;
  paymentConfirmed: boolean;
}

export const round2 = (value: number) => Math.round(value * 100) / 100;

export function driverDue(order: { feeAmount: number; driverFee?: number | null }, ratio: number): number {
  return round2(order.driverFee ?? order.feeAmount * ratio);
}

/** A courier earns on delivered orders only. */
export function courierOwed(orders: readonly EarningOrder[], ratio: number): number {
  return round2(
    orders.filter((o) => o.status === "DELIVERED").reduce((sum, o) => sum + driverDue(o, ratio), 0),
  );
}

/** A merchant owes the fees of live orders that no confirmed transfer has covered. */
export function merchantOwed(orders: readonly EarningOrder[]): number {
  return round2(
    orders
      .filter((o) => o.status !== "CANCELLED" && !o.paymentConfirmed)
      .reduce((sum, o) => sum + o.feeAmount, 0),
  );
}

export const balanceDue = (owed: number, paid: number) => Math.max(0, round2(owed - paid));

export function checkPayout(amount: number, owed: number, paid: number) {
  const balance = balanceDue(owed, paid);
  return round2(amount) > 0 && round2(amount) <= balance
    ? ({ ok: true, balanceAfter: round2(balance - amount) } as const)
    : ({ ok: false, balance } as const);
}

export class MemoryLedger implements LedgerRepository {
  private readonly entries: Payout[] = [];
  private readonly deductionEntries: Deduction[] = [];

  constructor(private readonly owed: (partyType: PartyType, partyId: string) => number) {}

  async record(input: NewPayout): Promise<PayoutResult> {
    const paid = (await this.paidByParty(input.partyType)).get(input.partyId) ?? 0;
    const deducted =
      input.partyType === "COURIER" ? (await this.deductedByCourier()).get(input.partyId) ?? 0 : 0;
    const check = checkPayout(input.amount, netEarnings(this.owed(input.partyType, input.partyId), deducted), paid);
    if (!check.ok) return { ok: false, error: "ExceedsBalance", balance: check.balance };
    const payout = { ...input, id: `pay_${this.entries.length + 1}`, createdAt: new Date() };
    this.entries.push(payout);
    return { ok: true, payout, balanceAfter: check.balanceAfter };
  }

  async list(partyType: PartyType, partyId: string): Promise<Payout[]> {
    return this.entries.filter((e) => e.partyType === partyType && e.partyId === partyId).reverse();
  }

  async deduct(input: NewDeduction): Promise<Deduction> {
    const entry: Deduction = {
      ...input,
      id: `ded_${this.deductionEntries.length + 1}`,
      createdAt: new Date(),
      voidedAt: null,
      voidedBy: null,
    };
    this.deductionEntries.push(entry);
    return entry;
  }

  async voidDeduction(id: string, by: string): Promise<Deduction | null> {
    const entry = this.deductionEntries.find((e) => e.id === id && !e.voidedAt);
    if (!entry) return null;
    entry.voidedAt = new Date();
    entry.voidedBy = by;
    return entry;
  }

  async deductions(courierId: string): Promise<Deduction[]> {
    return this.deductionEntries.filter((e) => e.courierId === courierId).reverse();
  }

  async deductedByCourier(): Promise<Map<string, number>> {
    const totals = new Map<string, number>();
    for (const e of this.deductionEntries) {
      if (!e.voidedAt) totals.set(e.courierId, round2((totals.get(e.courierId) ?? 0) + e.amount));
    }
    return totals;
  }

  async paidByParty(partyType: PartyType): Promise<Map<string, number>> {
    const totals = new Map<string, number>();
    for (const e of this.entries) {
      if (e.partyType === partyType) totals.set(e.partyId, round2((totals.get(e.partyId) ?? 0) + e.amount));
    }
    return totals;
  }
}
