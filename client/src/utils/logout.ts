import { disablePush } from "./push.ts";
import { clearRemembered, type RememberableRole } from "./remembered-login.ts";

/**
 * Ends the server session before leaving a portal. The admin and ops cookies
 * belong to the same staff identity, so signing out of one ends both.
 */
export async function logoutFromPortal(loginHref: string): Promise<void> {
  const role = loginHref.replace("/login/", "");
  const roles = role === "admin" || role === "ops" ? ["admin", "ops"] : [role];
  await disablePush();
  for (const r of roles) clearRemembered(r as RememberableRole);
  try {
    await Promise.all(
      roles.map((r) =>
        fetch("/api/auth/logout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role: r }),
        }),
      ),
    );
  } finally {
    window.location.assign(loginHref);
  }
}
