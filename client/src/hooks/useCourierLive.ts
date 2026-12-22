import { useEffect, useRef } from "react";

export interface CourierLive {
  courierId: string;
  isActive: boolean;
  isAvailable: boolean;
  activeTaskCount: number;
}

/** Polls the light courier status list while the tab is visible and hands it to `apply`. */
export function useCourierLive(apply: (live: CourierLive[]) => void, everyMs = 8_000): void {
  const latest = useRef(apply);
  latest.current = apply;
  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const data = await (await fetch("/api/admin/couriers-live")).json();
        if (!stopped && data.ok && Array.isArray(data.couriers) && data.couriers.length > 0) latest.current(data.couriers);
      } catch {
        // The next tick tries again.
      }
    };
    const timer = window.setInterval(() => void tick(), everyMs);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [everyMs]);
}

/** Overlays live status onto a courier list, keeping every other field. */
export function mergeCourierLive<T extends { courierId: string }>(rows: T[], live: CourierLive[]): T[] {
  const byId = new Map(live.map((l) => [l.courierId, l]));
  return rows.map((r) => {
    const l = byId.get(r.courierId);
    return l ? { ...r, isActive: l.isActive, isAvailable: l.isAvailable, activeTaskCount: l.activeTaskCount } : r;
  });
}
