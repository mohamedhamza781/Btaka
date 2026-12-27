import { useEffect } from "react";

/**
 * Keeps a screen at its designed size: no pinch or double-tap zoom, and inputs never trigger the zoom some phones
 * apply when a small field is focused. The page's viewport is put back when the screen is left.
 */
export function useNoZoom(): void {
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    const previous = meta?.content ?? null;
    if (meta) {
      meta.content = "width=device-width, initial-scale=1, maximum-scale=1, minimum-scale=1, user-scalable=no, viewport-fit=cover";
    }
    const style = document.createElement("style");
    style.textContent =
      "html,body{touch-action:pan-x pan-y;-webkit-text-size-adjust:100%;text-size-adjust:100%}" +
      "input,select,textarea{font-size:16px !important}";
    document.head.appendChild(style);
    // iOS ignores user-scalable=no, so the pinch gesture itself is stopped.
    const stop = (e: Event) => e.preventDefault();
    document.addEventListener("gesturestart", stop);
    document.addEventListener("gesturechange", stop);
    return () => {
      if (meta && previous !== null) meta.content = previous;
      style.remove();
      document.removeEventListener("gesturestart", stop);
      document.removeEventListener("gesturechange", stop);
    };
  }, []);
}
