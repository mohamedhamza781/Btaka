import { useEffect, useRef, useState } from "react";
import { Box, CircularProgress } from "@mui/material";

const TRIGGER_PX = 72;
const MAX_PULL_PX = 110;

/**
 * Pull the page down from its top to reload its data (the usual phone gesture). It only listens while the page is
 * scrolled to the top, shows a spinner while `onRefresh` runs, and leaves the browser's own pull-to-reload off so
 * the two never fight.
 */
export function PullToRefresh({ onRefresh }: { onRefresh: () => Promise<unknown> | void }) {
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const startY = useRef<number | null>(null);
  const pullRef = useRef(0);
  const busyRef = useRef(false);
  const latest = useRef(onRefresh);
  latest.current = onRefresh;

  useEffect(() => {
    const previous = document.body.style.overscrollBehaviorY;
    document.body.style.overscrollBehaviorY = "contain";

    const onStart = (e: TouchEvent) => {
      startY.current = window.scrollY <= 0 && !busyRef.current && e.touches.length === 1 ? e.touches[0].clientY : null;
    };
    const onMove = (e: TouchEvent) => {
      if (startY.current === null) return;
      const dy = e.touches[0].clientY - startY.current;
      if (dy <= 0 || window.scrollY > 0) {
        pullRef.current = 0;
        setPull(0);
        return;
      }
      pullRef.current = Math.min(MAX_PULL_PX, dy * 0.5);
      setPull(pullRef.current);
    };
    const onEnd = async () => {
      const reached = pullRef.current >= TRIGGER_PX * 0.5 + 8;
      startY.current = null;
      pullRef.current = 0;
      setPull(0);
      if (!reached || busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      try {
        // Stay visible long enough to be seen even when the data comes back at once.
        await Promise.all([latest.current(), new Promise((resolve) => window.setTimeout(resolve, 700))]);
      } catch {
        // A failed reload leaves the page as it was; the next pull tries again.
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    };

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      document.body.style.overscrollBehaviorY = previous;
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, []);

  const visible = busy || pull > 0;
  return (
    <Box
      aria-hidden={!visible}
      sx={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
        zIndex: (t) => t.zIndex.modal + 1,
        transform: `translateY(${busy ? 16 : Math.max(0, pull - 28)}px)`,
        opacity: visible ? 1 : 0,
        transition: pull > 0 ? "none" : "transform 0.2s ease, opacity 0.2s ease",
      }}
    >
      <Box sx={{ bgcolor: "#FFFFFF", borderRadius: "50%", boxShadow: 3, width: 40, height: 40, display: "grid", placeItems: "center" }}>
        {busy ? (
          <CircularProgress size={22} />
        ) : (
          <CircularProgress size={22} variant="determinate" value={Math.min(100, (pull / (TRIGGER_PX * 0.5 + 8)) * 100)} />
        )}
      </Box>
    </Box>
  );
}
