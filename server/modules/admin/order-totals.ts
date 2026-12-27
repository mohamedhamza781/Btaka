/**
 * Dashboard and ledger totals from grouped orders (Story 23). The database
 * groups identical orders, so the work grows with the number of distinct
 * prices rather than with the number of orders. Courier dues are still rounded
 * per order: a group shares one fee, so rounding once and multiplying is exact.
 */
import { driverDue, round2 } from "../finance/ledger.ts";

export interface OrderGroup {
  status: string;
  courierId: string | null;
  merchantId: string | null;
  isB2B: boolean;
  feeAmount: number;
  /** Goods price per order in the group; absent for orders without one. */
  parcelValue?: number;
  driverFee: number | null;
  paymentConfirmed: boolean;
  count: number;
}

const ACTIVE = new Set(["COURIER_ASSIGNED", "PARCEL_PICKED_UP", "OUT_FOR_DELIVERY"]);
const FAILED = new Set(["DELIVERY_FAILED", "CANCELLED"]);

export interface CourierTotals {
  active: number;
  delivered: number;
  earned: number;
}

export interface MerchantTotals {
  orders: number;
  fees: number;
  /** Fees of live orders that no confirmed transfer has covered. */
  owed: number;
  /** Goods value of delivered orders, collected by couriers. */
  parcels: number;
}

/**
 * What the ledger settles with a store: the unpaid delivery fees, or, for a store that
 * also has parcels collected for it, the collected parcel value net of those fees.
 */
export function merchantSettlementOwed(totals: MerchantTotals | undefined, mode: string | undefined): number {
  if (!totals) return 0;
  return mode === "PARCEL_AND_DELIVERY" ? Math.max(0, round2(totals.parcels - totals.owed)) : totals.owed;
}

function entry<T>(map: Map<string, T>, key: string, start: () => T): T {
  let value = map.get(key);
  if (!value) {
    value = start();
    map.set(key, value);
  }
  return value;
}

/**
 * `legFees` are what couriers earned carrying parcels from stores to a sorting point; they count as
 * earnings and as courier dues like a delivered order does.
 */
export function summarizeOrders(groups: readonly OrderGroup[], ratio: number, legFees?: ReadonlyMap<string, number>) {
  const couriers = new Map<string, CourierTotals>();
  const merchants = new Map<string, MerchantTotals>();
  let b2c = 0;
  let b2b = 0;
  let delivered = 0;
  let failed = 0;
  // Delivery income counts only once the sender's payment notice was uploaded and approved.
  let revenue = 0;
  let courierDues = 0;
  let incomeDues = 0;

  for (const g of groups) {
    if (g.isB2B) b2b += g.count;
    else b2c += g.count;
    if (FAILED.has(g.status)) failed += g.count;

    const courier = g.courierId
      ? entry(couriers, g.courierId, () => ({ active: 0, delivered: 0, earned: 0 }))
      : null;
    if (courier && ACTIVE.has(g.status)) courier.active += g.count;

    if (g.status === "DELIVERED") {
      const dues = driverDue(g, ratio) * g.count;
      delivered += g.count;
      if (g.paymentConfirmed) {
        revenue += g.feeAmount * g.count;
        incomeDues += dues;
      }
      courierDues += dues;
      if (courier) {
        courier.delivered += g.count;
        courier.earned = round2(courier.earned + dues);
      }
    }

    if (g.merchantId) {
      const merchant = entry(merchants, g.merchantId, () => ({ orders: 0, fees: 0, owed: 0, parcels: 0 }));
      merchant.orders += g.count;
      merchant.fees = round2(merchant.fees + g.feeAmount * g.count);
      if (g.status === "DELIVERED") merchant.parcels = round2(merchant.parcels + (g.parcelValue ?? 0) * g.count);
      if (g.status !== "CANCELLED" && !g.paymentConfirmed) {
        merchant.owed = round2(merchant.owed + g.feeAmount * g.count);
      }
    }
  }

  for (const [courierId, amount] of legFees ?? []) {
    const courier = entry(couriers, courierId, () => ({ active: 0, delivered: 0, earned: 0 }));
    courier.earned = round2(courier.earned + amount);
    courierDues += amount;
    incomeDues += amount;
  }

  const closed = delivered + failed;
  return {
    b2cCount: b2c,
    b2bCount: b2b,
    kpis: {
      totalRevenue: round2(revenue),
      platformCommission: round2(revenue - incomeDues),
      totalCourierDues: round2(courierDues),
      deliveredCount: delivered,
      failedCount: failed,
      deliveryRate: closed > 0 ? Math.round((delivered / closed) * 100) : 100,
      returnRate: closed > 0 ? Math.round((failed / closed) * 100) : 0,
    },
    couriers,
    merchants,
  };
}
