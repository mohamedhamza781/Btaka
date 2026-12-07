import type { AcceptingOrdersState } from "../orders/ports.ts";

export interface IntakeScheduleConfig {
  acceptingOrders: boolean;
  pauseMessageAr: string;
  blackoutEnabled: boolean;
  blackoutStart: string;
  blackoutEnd: string;
}

const HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const SAFE_RECEIPT_DATA_URL_PREFIXES = [
  "data:image/png;base64,",
  "data:image/jpeg;base64,",
  "data:image/jpg;base64,",
  "data:image/webp;base64,",
];
const MAX_RECEIPT_LENGTH = 2_000_000;

/**
 * Validates that a string is a 24-hour HH:mm clock time (00:00 - 23:59).
 */
export function isValidTimeHHmm(value: string): boolean {
  return HHMM_REGEX.test(value.trim());
}

function toMinutes(hhmm: string): number | null {
  const match = HHMM_REGEX.exec(hhmm.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function getMinutesInTimezone(now: Date, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);
    const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24;
    const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
    return hour * 60 + minute;
  } catch {
    return now.getHours() * 60 + now.getMinutes();
  }
}

/**
 * Checks whether the given instant falls inside [startHHmm, endHHmm) in the
 * target timezone, supporting both same-day and overnight windows.
 */
export function isWithinBlackoutWindow(
  now: Date,
  startHHmm: string,
  endHHmm: string,
  timeZone = "Asia/Gaza",
): boolean {
  const start = toMinutes(startHHmm);
  const end = toMinutes(endHHmm);
  if (start === null || end === null || start === end) {
    return false;
  }
  const current = getMinutesInTimezone(now, timeZone);
  if (start < end) {
    return current >= start && current < end;
  }
  return current >= start || current < end;
}

/**
 * Evaluates whether the platform is currently accepting new B2C and B2B orders,
 * combining the manual pause toggle with the recurring daily blackout window.
 */
export function evaluateIntakeState(
  config: IntakeScheduleConfig,
  now: Date = new Date(),
  timeZone = "Asia/Gaza",
): AcceptingOrdersState {
  if (!config.acceptingOrders) {
    return {
      accepting: false,
      pauseMessageAr: config.pauseMessageAr,
      pauseMessageEn: "Order intake is temporarily paused",
    };
  }

  if (
    config.blackoutEnabled &&
    isWithinBlackoutWindow(now, config.blackoutStart, config.blackoutEnd, timeZone)
  ) {
    return {
      accepting: false,
      pauseMessageAr: `${config.pauseMessageAr} (فترة إيقاف استقبال الطلبات: ${config.blackoutStart} - ${config.blackoutEnd})`,
      pauseMessageEn: `Order intake is paused during scheduled blackout (${config.blackoutStart} - ${config.blackoutEnd})`,
    };
  }

  return { accepting: true };
}

/**
 * Sanitizes a transfer receipt image URL or base64 data URI, rejecting unsafe
 * MIME types (such as SVG/HTML) and oversized payloads.
 */
export function sanitizeReceiptUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_RECEIPT_LENGTH) return null;
  if (trimmed.startsWith("https://")) return trimmed;
  if (
    SAFE_RECEIPT_DATA_URL_PREFIXES.some((prefix) =>
      trimmed.toLowerCase().startsWith(prefix),
    )
  ) {
    return trimmed;
  }
  return null;
}
