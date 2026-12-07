import type { Address, PricingQuote, ServiceType } from "../../shared/types.ts";

export interface DistancePricingRule {
  baseFee: number;
  perKmRate: number;
  expressMultiplier: number;
  minFee: number;
}

export interface DistanceMatrixPort {
  getDistanceKm(from: Address, to: Address): Promise<number>;
}

export interface PricingRulePort {
  getActiveB2CRule(): Promise<DistancePricingRule>;
}

export type QuoteResult =
  | { ok: true; quote: PricingQuote }
  | { ok: false; error: "InvalidAddress" | "InvalidDistance" };

export interface QuoteDeps {
  distanceMatrix: DistanceMatrixPort;
  pricingRules: PricingRulePort;
  generateId: (prefix: string) => string;
  now: () => Date;
}

function isValidAddress(addr: Address): boolean {
  return (
    addr.city.trim().length > 0 &&
    addr.area.trim().length > 0 &&
    addr.neighborhood.trim().length > 0 &&
    addr.details.trim().length > 0
  );
}

/**
 * Calculates an authoritative server-side B2C delivery fee based on
 * Admin-configured distance rules from pickup to delivery address.
 */
export async function calculateDistanceQuote(
  deps: QuoteDeps,
  from: Address,
  to: Address,
  serviceType: ServiceType,
): Promise<QuoteResult> {
  if (!isValidAddress(from) || !isValidAddress(to)) {
    return { ok: false, error: "InvalidAddress" };
  }

  const distanceKm = await deps.distanceMatrix.getDistanceKm(from, to);
  if (!Number.isFinite(distanceKm) || distanceKm < 0) {
    return { ok: false, error: "InvalidDistance" };
  }

  const rule = await deps.pricingRules.getActiveB2CRule();
  const rawFee = rule.baseFee + distanceKm * rule.perKmRate;
  const serviceAdjusted =
    serviceType === "EXPRESS" ? rawFee * rule.expressMultiplier : rawFee;
  const feeAmount = Math.max(rule.minFee, Math.round(serviceAdjusted * 100) / 100);

  return {
    ok: true,
    quote: {
      quoteId: deps.generateId("qt"),
      distanceKm,
      feeAmount,
      currency: "ILS",
      serviceType,
      calculatedAt: deps.now(),
    },
  };
}
