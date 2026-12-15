/** Typed order fields survive closing the app; receipt images never do (AC 18.6). */
const KEY = "batka_order_draft";

export function loadDraft<T extends object>(key = KEY): Partial<T> {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) ?? "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveDraft(draft: object, key = KEY): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // The draft is a convenience; losing it is harmless.
  }
}

export function clearDraft(key = KEY): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing to clear.
  }
}
