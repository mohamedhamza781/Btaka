/** Delivery time set by Operations (Story 16); the app never computes one. */
export function etaRemainingMs(
  etaMinutes: number | null | undefined,
  etaSetAt: string | null | undefined,
  now: number,
): number | null {
  if (!etaMinutes || !etaSetAt) return null;
  return Math.max(0, new Date(etaSetAt).getTime() + etaMinutes * 60_000 - now);
}

export function formatCountdown(remainingMs: number): string {
  const totalSec = Math.max(0, Math.floor(remainingMs / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}
