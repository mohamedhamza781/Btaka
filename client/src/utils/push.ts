/**
 * Subscribes this device to Web Push for the signed-in portal (Story 21). It
 * does nothing when the browser lacks support or the server has no keys.
 */
function toBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64Url.length / 4) * 4, "=");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

const supported = () => "serviceWorker" in navigator && "PushManager" in window;

const post = (path: string, body: unknown) =>
  fetch(`/api/notifications/push/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

export async function enablePush(channel: string, targetId?: string | null): Promise<void> {
  if (!supported() || Notification.permission !== "granted") return;
  try {
    const { publicKey } = await (await fetch("/api/notifications/push/key")).json();
    if (!publicKey) return;
    const registration = await navigator.serviceWorker.ready;
    const subscription =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: toBytes(publicKey),
      }));
    const { endpoint, keys } = subscription.toJSON();
    await post("subscribe", { channel, ...(targetId ? { targetId } : {}), endpoint, keys });
  } catch {
    // The in-app notifications keep working; the next visit tries again.
  }
}

/** Call before signing out so the next person on this device gets nothing. */
export async function disablePush(): Promise<void> {
  if (!supported()) return;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) return;
    await post("unsubscribe", { endpoint: subscription.endpoint });
    await subscription.unsubscribe();
  } catch {
    // Signing out must never be blocked by this.
  }
}
