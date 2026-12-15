import { useEffect, useRef } from "react";

export const REFRESH_EVENT = "batka:refresh";

/**
 * Runs `load` when the live channel says data changed, when the connection
 * returns, when the tab is shown again, and on a slow timer in case the stream
 * is blocked (Story 19). Bursts merge into one reload.
 */
export function useLiveRefresh(load: () => void, fallbackMs = 60_000): void {
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    let timer: number | undefined;
    const soon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => latest.current(), 700);
    };
    const visible = () => document.visibilityState === "visible" && soon();
    window.addEventListener(REFRESH_EVENT, soon);
    window.addEventListener("online", soon);
    document.addEventListener("visibilitychange", visible);
    const slow = window.setInterval(() => document.visibilityState === "visible" && latest.current(), fallbackMs);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(slow);
      window.removeEventListener(REFRESH_EVENT, soon);
      window.removeEventListener("online", soon);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [fallbackMs]);
}
