/**
 * Installable app support for the customer and merchant portals.
 * The browser fires `beforeinstallprompt` once and early, so it is captured
 * here at startup rather than inside a component.
 */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let promptEvent: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

export function setupPwa(): void {
  // Whoever installs from a portal must come back to that portal, not the customer one.
  const portal = ["merchant", "courier"].find((name) => window.location.pathname.includes(`/${name}`));
  if (portal) {
    document
      .querySelector('link[rel="manifest"]')
      ?.setAttribute("href", `/manifest-${portal}.webmanifest`);
  }
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    promptEvent = event as InstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    promptEvent = null;
    notify();
  });
  if ("serviceWorker" in navigator) {
    void navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
}

export function subscribeToInstall(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const canPromptInstall = (): boolean => promptEvent !== null;

export async function promptInstall(): Promise<void> {
  const event = promptEvent;
  if (!event) return;
  promptEvent = null;
  await event.prompt();
  await event.userChoice;
  notify();
}

export function isInstalled(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** iOS has no install event; the user adds the app from the share menu. */
export const isIos = (): boolean => /iphone|ipad|ipod/i.test(navigator.userAgent);
