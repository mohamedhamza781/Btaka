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
  recordedBy: string;
  createdAt: Date;
}

export type NewPayout = Omit<Payout, "id" | "createdAt">;

export type PayoutResult =
  | { ok: true; payout: Payout; balanceAfter: number }
  | { ok: false; error: "ExceedsBalance"; balance: number }
  | { ok: false; error: "Busy" };

export interface LedgerRepository {
  /** Checks the balance and stores the entry as one atomic step. */
  record(input: NewPayout): Promise<PayoutResult>;
  list(partyType: PartyType, partyId: string): Promise<Payout[]>;
  paidByParty(partyType: PartyType): Promise<Map<string, number>>;
}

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

  constructor(private readonly owed: (partyType: PartyType, partyId: string) => number) {}

  async record(input: NewPayout): Promise<PayoutResult> {
    const paid = (await this.paidByParty(input.partyType)).get(input.partyId) ?? 0;
    const check = checkPayout(input.amount, this.owed(input.partyType, input.partyId), paid);
    if (!check.ok) return { ok: false, error: "ExceedsBalance", balance: check.balance };
    const payout = { ...input, id: `pay_${this.entries.length + 1}`, createdAt: new Date() };
    this.entries.push(payout);
    return { ok: true, payout, balanceAfter: check.balanceAfter };
  }

  async list(partyType: PartyType, partyId: string): Promise<Payout[]> {
    return this.entries.filter((e) => e.partyType === partyType && e.partyId === partyId).reverse();
  }

  async paidByParty(partyType: PartyType): Promise<Map<string, number>> {
    const totals = new Map<string, number>();
    for (const e of this.entries) {
      if (e.partyType === partyType) totals.set(e.partyId, round2((totals.get(e.partyId) ?? 0) + e.amount));
    }
    return totals;
  }
}
