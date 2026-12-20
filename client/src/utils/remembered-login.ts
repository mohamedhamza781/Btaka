import type { LoginRole, StaffAuthPayload } from "../modules/auth/LoginView.tsx";

/**
 * "Stay signed in" (Story 36). Only the display data of the account is kept on
 * the phone. The session itself is an HttpOnly cookie the page cannot read, and
 * the server is asked to confirm it every time the app starts.
 */
export type RememberableRole = Exclude<LoginRole, "customer">;

const key = (role: RememberableRole) => `batka_remember_${role}`;

export function saveRemembered(role: RememberableRole, auth: StaffAuthPayload): void {
  try {
    window.localStorage.setItem(key(role), JSON.stringify(auth));
  } catch {
    // Storage may be full or blocked; the user then signs in next time.
  }
}

export function loadRemembered(role: RememberableRole): StaffAuthPayload | null {
  try {
    const raw = window.localStorage.getItem(key(role));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StaffAuthPayload;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function clearRemembered(role: RememberableRole): void {
  try {
    window.localStorage.removeItem(key(role));
  } catch {
    // Nothing to clear.
  }
}

/** The server's answer for a remembered role, or null when the session is gone. */
export async function confirmRemembered(role: RememberableRole): Promise<StaffAuthPayload | null> {
  try {
    const res = await fetch(`/api/auth/session?role=${role}`);
    if (res.status === 401) {
      clearRemembered(role);
      return null;
    }
    if (!res.ok) return loadRemembered(role); // offline or server trouble: keep what we know
    const data = await res.json();
    return {
      userId: data.userId,
      displayName: data.displayName,
      roleName: data.roleName,
      permissions: data.permissions,
    };
  } catch {
    return loadRemembered(role);
  }
}
