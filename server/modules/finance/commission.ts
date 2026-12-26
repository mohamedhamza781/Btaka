/**
 * The driver's share of a delivery fee comes only from the saved settings. With no saved percentage
 * nothing is assumed: the share is zero, and assignments must name a fee until Operations set one.
 */
export const commissionRatio = (pct: number | null | undefined): number => (pct ?? 0) / 100;

export const hasCommission = (pct: number | null | undefined): pct is number => typeof pct === "number";
