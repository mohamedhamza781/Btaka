import type { ServiceType } from "../../shared/types.ts";

export interface ZoneFee {
  name: string;
  deliveryFee?: number | null;
}

export interface ZonePairRule {
  fromZone: string;
  toZone: string;
  fixedFee: number;
  expressFee?: number | null;
  distanceKm?: number | null;
}

const EXPRESS_MULTIPLIER = 1.5;

/**
 * Fixed price between two neighborhoods (Story 11). A rule for the exact pair
 * wins; otherwise the higher of the two zone fees applies. Null means neither
 * is configured and the caller falls back to the flat base fee.
 */
export function resolveZoneFee(
  zones: readonly ZoneFee[],
  rules: readonly ZonePairRule[],
  from: string,
  to: string,
  serviceType: ServiceType,
): number | null {
  const express = serviceType === "EXPRESS";
  const rule = rules.find(
    (r) => (r.fromZone === from && r.toZone === to) || (r.fromZone === to && r.toZone === from),
  );
  if (rule) {
    if (!express) return rule.fixedFee;
    return rule.expressFee ?? Math.round(rule.fixedFee * EXPRESS_MULTIPLIER);
  }
  const fees = zones
    .filter((z) => z.name === from || z.name === to)
    .map((z) => z.deliveryFee)
    .filter((fee): fee is number => typeof fee === "number" && fee > 0);
  if (fees.length === 0) return null;
  const fee = Math.max(...fees);
  return express ? Math.round(fee * EXPRESS_MULTIPLIER) : fee;
}

/**
 * Returns the Admin-configured approximate distance (km) for a zone pair,
 * or null when no distance was recorded for the route.
 */
export function resolveZoneDistance(
  rules: readonly ZonePairRule[],
  from: string,
  to: string,
): number | null {
  const rule = rules.find(
    (r) => (r.fromZone === from && r.toZone === to) || (r.fromZone === to && r.toZone === from),
  );
  if (!rule || typeof rule.distanceKm !== "number" || !Number.isFinite(rule.distanceKm) || rule.distanceKm <= 0) {
    return null;
  }
  return rule.distanceKm;
}
