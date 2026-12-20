/**
 * Discount codes (Story 37). Operations define the code, its percentage or fixed
 * amount and its limits; the customer enters it at checkout. The server decides
 * the discount from the delivery fee it calculated itself, never from the client.
 */
export type DiscountKind = "PERCENT" | "FIXED";

export interface DiscountCode {
  id: string;
  code: string;
  kind: DiscountKind;
  value: number;
  /** Upper bound of one discount in shekels (useful for percentages). */
  maxDiscount: number | null;
  /** The delivery fee must be at least this much for the code to apply. */
  minFee: number | null;
  expiresAt: Date | null;
  /** Total uses allowed across all customers; null means unlimited. */
  maxUses: number | null;
  perCustomerLimit: number;
  usedCount: number;
  isActive: boolean;
  note: string;
  createdBy: string;
  createdAt: Date;
}

export type NewDiscountCode = Pick<
  DiscountCode,
  "code" | "kind" | "value" | "maxDiscount" | "minFee" | "expiresAt" | "maxUses" | "perCustomerLimit" | "note" | "createdBy"
>;

export type DiscountRejection =
  | "Unknown"
  | "Inactive"
  | "Expired"
  | "Exhausted"
  | "CustomerLimit"
  | "MinimumFee";

export const DISCOUNT_MESSAGES: Record<DiscountRejection, string> = {
  Unknown: "كود الخصم غير صحيح",
  Inactive: "كود الخصم غير مفعّل حالياً",
  Expired: "انتهت صلاحية كود الخصم",
  Exhausted: "تم استنفاد عدد مرات استخدام هذا الكود",
  CustomerLimit: "سبق أن استخدمت هذا الكود",
  MinimumFee: "رسوم التوصيل أقل من الحد الأدنى لتطبيق هذا الكود",
};

export const MAX_PERCENT = 100;
export const round2 = (value: number) => Math.round(value * 100) / 100;

export const normalizeCode = (raw: string) => raw.trim().toUpperCase().replace(/\s+/g, "");

export type DiscountResult =
  | { ok: true; amount: number; finalFee: number }
  | { ok: false; reason: DiscountRejection };

/** The discount of one code on one delivery fee; never more than the fee itself. */
export function evaluateDiscount(
  code: DiscountCode | null,
  fee: number,
  now: Date,
  usedByCustomer: number,
): DiscountResult {
  if (!code) return { ok: false, reason: "Unknown" };
  if (!code.isActive) return { ok: false, reason: "Inactive" };
  if (code.expiresAt && code.expiresAt.getTime() <= now.getTime()) return { ok: false, reason: "Expired" };
  if (code.maxUses !== null && code.usedCount >= code.maxUses) return { ok: false, reason: "Exhausted" };
  if (usedByCustomer >= code.perCustomerLimit) return { ok: false, reason: "CustomerLimit" };
  if (code.minFee !== null && fee < code.minFee) return { ok: false, reason: "MinimumFee" };
  let amount = code.kind === "PERCENT" ? round2((fee * code.value) / 100) : code.value;
  if (code.maxDiscount !== null) amount = Math.min(amount, code.maxDiscount);
  amount = round2(Math.min(amount, fee));
  return { ok: true, amount, finalFee: round2(fee - amount) };
}

export type ReserveResult = { ok: true } | { ok: false; reason: DiscountRejection };

export interface DiscountRepository {
  create(input: NewDiscountCode): Promise<DiscountCode | null>; // null: the code already exists
  list(): Promise<DiscountCode[]>;
  findByCode(code: string): Promise<DiscountCode | null>;
  setActive(id: string, isActive: boolean): Promise<DiscountCode | null>;
  usesBy(codeId: string, customerKey: string): Promise<number>;
  /** Counts the use atomically, so limits hold under concurrent orders. */
  reserve(input: { code: string; customerKey: string; orderId: string; fee: number; now: Date }): Promise<
    ({ ok: true; amount: number; finalFee: number } | { ok: false; reason: DiscountRejection })
  >;
  /** Gives the use back when the order could not be completed. */
  release(orderId: string): Promise<void>;
}

export class MemoryDiscountRepository implements DiscountRepository {
  private readonly codes: DiscountCode[] = [];
  private readonly redemptions: Array<{ codeId: string; customerKey: string; orderId: string }> = [];

  async create(input: NewDiscountCode): Promise<DiscountCode | null> {
    if (this.codes.some((c) => c.code === input.code)) return null;
    const entry: DiscountCode = {
      ...input,
      id: `dsc_${this.codes.length + 1}`,
      usedCount: 0,
      isActive: true,
      createdAt: new Date(),
    };
    this.codes.push(entry);
    return entry;
  }

  async list(): Promise<DiscountCode[]> {
    return [...this.codes].reverse();
  }

  async findByCode(code: string): Promise<DiscountCode | null> {
    return this.codes.find((c) => c.code === code) ?? null;
  }

  async setActive(id: string, isActive: boolean): Promise<DiscountCode | null> {
    const entry = this.codes.find((c) => c.id === id);
    if (!entry) return null;
    entry.isActive = isActive;
    return entry;
  }

  async usesBy(codeId: string, customerKey: string): Promise<number> {
    return this.redemptions.filter((r) => r.codeId === codeId && r.customerKey === customerKey).length;
  }

  async reserve(input: { code: string; customerKey: string; orderId: string; fee: number; now: Date }) {
    const entry = await this.findByCode(input.code);
    const result = evaluateDiscount(entry, input.fee, input.now, entry ? await this.usesBy(entry.id, input.customerKey) : 0);
    if (!result.ok || !entry) return result.ok ? { ok: false as const, reason: "Unknown" as const } : result;
    entry.usedCount += 1;
    this.redemptions.push({ codeId: entry.id, customerKey: input.customerKey, orderId: input.orderId });
    return result;
  }

  async release(orderId: string): Promise<void> {
    const index = this.redemptions.findIndex((r) => r.orderId === orderId);
    if (index < 0) return;
    const [removed] = this.redemptions.splice(index, 1);
    const entry = this.codes.find((c) => c.id === removed.codeId);
    if (entry) entry.usedCount = Math.max(0, entry.usedCount - 1);
  }
}
