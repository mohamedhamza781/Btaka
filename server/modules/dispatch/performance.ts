/** Courier results over a day, month or year in Gaza time (Story 29). */
export type Period = "day" | "month" | "year";

const ZONE = "Asia/Gaza";

/** The instant a calendar date begins in Gaza, whatever the server's own zone is. */
function gazaStart(year: number, monthIndex: number, day: number): Date {
  const guess = Date.UTC(year, monthIndex, day);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: ZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(guess));
  const at = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const wall = Date.UTC(at("year"), at("month") - 1, at("day"), at("hour"), at("minute"));
  return new Date(guess - (wall - guess));
}

export function today(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(now);
}

/** `[from, to)` of the period that contains `date` (YYYY-MM-DD). */
export function periodRange(period: Period, date: string): { from: Date; to: Date } {
  const [year, month, day] = date.split("-").map(Number);
  if (period === "year") return { from: gazaStart(year, 0, 1), to: gazaStart(year + 1, 0, 1) };
  if (period === "month") return { from: gazaStart(year, month - 1, 1), to: gazaStart(year, month, 1) };
  return { from: gazaStart(year, month - 1, day), to: gazaStart(year, month - 1, day + 1) };
}

export interface CourierProfile {
  courierId: string;
  name: string;
  phone: string;
  zone: string;
  vehicleType: string;
  vehicleName?: string;
  avatarUrl?: string | null;
  isActive: boolean;
  isAvailable: boolean;
  shiftStart: string;
  shiftEnd: string;
  activeTaskCount: number;
}

export interface FinishedDelivery {
  orderId: string;
  courierId: string;
  outcome: "DELIVERED" | "DELIVERY_FAILED";
  earned: number;
}

export interface DeliveryRating {
  orderId: string;
  stars: number;
  courierStars: number | null;
  comment: string;
}

const average = (values: number[]) =>
  values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : null;

/** One row per courier, best rated first, then by number of deliveries. */
export function summarizeCouriers(
  couriers: readonly CourierProfile[],
  deliveries: readonly FinishedDelivery[],
  ratings: readonly DeliveryRating[],
  /** What each courier earned in the period carrying parcels from stores to a sorting point. */
  legFees: ReadonlyMap<string, number> = new Map(),
) {
  const rows = couriers.map((courier) => {
    // An order counts once per outcome, even if the event was recorded twice.
    const own = [
      ...new Map(
        deliveries
          .filter((d) => d.courierId === courier.courierId)
          .map((d) => [`${d.orderId}:${d.outcome}`, d]),
      ).values(),
    ];
    const delivered = own.filter((d) => d.outcome === "DELIVERED");
    const ids = new Set(delivered.map((d) => d.orderId));
    const rated = ratings.filter((r) => ids.has(r.orderId));
    const courierStars = rated.flatMap((r) => (r.courierStars ? [r.courierStars] : []));
    return {
      ...courier,
      delivered: delivered.length,
      failed: own.length - delivered.length,
      earned:
        Math.round((delivered.reduce((sum, d) => sum + d.earned, 0) + (legFees.get(courier.courierId) ?? 0)) * 100) / 100,
      rating: average(courierStars),
      ratingCount: courierStars.length,
      serviceRating: average(rated.map((r) => r.stars)),
      comments: rated.filter((r) => r.comment).map((r) => ({ stars: r.courierStars, text: r.comment })),
    };
  });
  return rows.sort(
    (a, b) =>
      (b.rating ?? 0) - (a.rating ?? 0) || b.ratingCount - a.ratingCount || b.delivered - a.delivered,
  );
}
