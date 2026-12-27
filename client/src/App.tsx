import { disablePush } from "./utils/push.ts";
import { lazy, Suspense, useEffect, useState } from "react";
import { CssBaseline, ThemeProvider } from "@mui/material";
import { batkaTheme } from "./theme/batkaTheme.ts";
import { LoginView, type LoginRole, type StaffAuthPayload } from "./modules/auth/LoginView.tsx";
import { CustomerLoginView, type CustomerSession } from "./modules/auth/CustomerLoginView.tsx";
import { SplashLoader } from "./components/SplashLoader.tsx";
import { NotificationProvider } from "./components/NotificationProvider.tsx";
import { confirmRemembered, loadRemembered, type RememberableRole } from "./utils/remembered-login.ts";

// Each portal is downloaded only when it is opened.
const CustomerView = lazy(() => import("./modules/customer/CustomerView.tsx").then((m) => ({ default: m.CustomerView })));
const MerchantView = lazy(() => import("./modules/merchant/MerchantView.tsx").then((m) => ({ default: m.MerchantView })));
const CourierView = lazy(() => import("./modules/courier/CourierView.tsx").then((m) => ({ default: m.CourierView })));
const AdminView = lazy(() => import("./modules/admin/AdminView.tsx").then((m) => ({ default: m.AdminView })));
const OpsMonitorView = lazy(() => import("./modules/admin/OpsMonitorView.tsx").then((m) => ({ default: m.OpsMonitorView })));

type RoutePath =
  | "/"
  | "/customer"
  | "/merchant"
  | "/courier"
  | "/admin"
  | "/ops"
  | "/login/customer"
  | "/login/merchant"
  | "/login/courier"
  | "/login/admin"
  | "/login/ops";

function normalizePath(pathname: string): RoutePath {
  if (pathname.startsWith("/login/customer")) return "/login/customer";
  if (pathname.startsWith("/login/merchant")) return "/login/merchant";
  if (pathname.startsWith("/login/courier")) return "/login/courier";
  if (pathname.startsWith("/login/admin")) return "/login/admin";
  if (pathname.startsWith("/login/ops")) return "/login/ops";
  if (pathname.startsWith("/customer")) return "/customer";
  if (pathname.startsWith("/merchant")) return "/merchant";
  if (pathname.startsWith("/courier")) return "/courier";
  if (pathname.startsWith("/admin")) return "/admin";
  if (pathname.startsWith("/ops")) return "/ops";
  return "/";
}

const CUSTOMER_SESSION_KEY = "batka_customer_session";

const REMEMBERABLE: readonly RememberableRole[] = ["merchant", "courier", "admin", "ops"];
const PORTAL_PATH: Record<RememberableRole, "/merchant" | "/courier" | "/admin" | "/ops"> = {
  merchant: "/merchant",
  courier: "/courier",
  admin: "/admin",
  ops: "/ops",
};

function loadStoredCustomerSession(): CustomerSession | null {
  try {
    const raw = window.localStorage.getItem(CUSTOMER_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CustomerSession;
    return parsed?.customerId ? parsed : null;
  } catch {
    return null;
  }
}

export function App() {
  // The page was brand blue before the app ran; from here the app paints its own background.
  useEffect(() => {
    document.getElementById("boot-bg")?.remove();
  }, []);
  const [loading, setLoading] = useState(true);
  const [customerSession, setCustomerSession] = useState<CustomerSession | null>(() =>
    loadStoredCustomerSession(),
  );
  const [route, setRoute] = useState<RoutePath>(() => {
    const initial = normalizePath(window.location.pathname);
    if ((initial === "/" || initial === "/login/customer") && loadStoredCustomerSession()) {
      window.history.replaceState({}, "", "/customer");
      return "/customer";
    }
    return initial;
  });
  // A remembered portal opens straight away; the server confirms the session right after.
  const [authedRoles, setAuthedRoles] = useState<Record<LoginRole, boolean>>(() => ({
    customer: Boolean(loadStoredCustomerSession()),
    merchant: Boolean(loadRemembered("merchant")),
    courier: Boolean(loadRemembered("courier")),
    admin: Boolean(loadRemembered("admin")),
    ops: Boolean(loadRemembered("ops")),
  }));
  const [staffAuth, setStaffAuth] = useState<StaffAuthPayload | null>(
    () => loadRemembered("ops") ?? loadRemembered("admin"),
  );
  const [merchantAuth, setMerchantAuth] = useState<StaffAuthPayload | null>(() => loadRemembered("merchant"));
  const [courierAuth, setCourierAuth] = useState<StaffAuthPayload | null>(() => loadRemembered("courier"));

  // Confirm remembered sessions with the server; an expired one falls back to the login form.
  useEffect(() => {
    for (const role of REMEMBERABLE) {
      if (!loadRemembered(role)) continue;
      void confirmRemembered(role).then((auth) => {
        setAuthedRoles((prev) => ({ ...prev, [role]: Boolean(auth) }));
        if (!auth) return;
        if (role === "merchant") setMerchantAuth(auth);
        else if (role === "courier") setCourierAuth(auth);
        else setStaffAuth(auth);
        // Someone who opens the login page of a remembered portal lands in the portal.
        if (normalizePath(window.location.pathname) === `/login/${role}`) {
          window.history.replaceState({}, "", PORTAL_PATH[role]);
          setRoute(PORTAL_PATH[role]);
        }
      });
    }
  }, []);

  // A customer stays signed in until they sign out. Each time the app opens or comes back to the front, the server
  // renews the sign-in; only a session the server no longer knows sends them back to the login form.
  useEffect(() => {
    const confirm = () => {
      if (!loadStoredCustomerSession()) return;
      void fetch("/api/auth/customer/session")
        .then((res) => {
          if (res.status === 401) handleCustomerLogout();
        })
        .catch(() => undefined); // offline: keep the customer signed in
    };
    confirm();
    const onVisible = () => document.visibilityState === "visible" && confirm();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setLoading(false), 1100);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const onPopState = () => setRoute(normalizePath(window.location.pathname));
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  function navigate(path: RoutePath) {
    window.history.pushState({}, "", path);
    setRoute(path);
  }

  function handleLoginSuccess(
    role: LoginRole,
    target: "/customer" | "/merchant" | "/courier" | "/admin" | "/ops",
  ) {
    setAuthedRoles((prev) => ({ ...prev, [role]: true }));
    navigate(target);
  }

  function handleCustomerAuthSuccess(customer: CustomerSession) {
    try {
      window.localStorage.setItem(CUSTOMER_SESSION_KEY, JSON.stringify(customer));
    } catch {
      // Ignore storage quota errors
    }
    setCustomerSession(customer);
    handleLoginSuccess("customer", "/customer");
  }

  function handleCustomerLogout() {
    void disablePush();
    void fetch("/api/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "customer" }),
    });
    try {
      window.localStorage.removeItem(CUSTOMER_SESSION_KEY);
    } catch {
      // Ignore storage errors
    }
    setCustomerSession(null);
    setAuthedRoles((prev) => ({ ...prev, customer: false }));
    navigate("/");
  }

  return (
    <ThemeProvider theme={batkaTheme}>
      <CssBaseline />
      <NotificationProvider>

      {loading ? (
        <SplashLoader />
      ) : (
        <Suspense fallback={<SplashLoader />}>
          {/* Root "/" and "/login/customer" open CustomerLoginView unless already signed in */}
          {(route === "/" || route === "/login/customer") && !customerSession && (
            <CustomerLoginView
              onSuccess={handleCustomerAuthSuccess}
            />
          )}
          {(route === "/customer" ||
            ((route === "/" || route === "/login/customer") && Boolean(customerSession))) && (
            <CustomerView
              customer={customerSession}
              onCustomerUpdated={handleCustomerAuthSuccess}
              onLogout={handleCustomerLogout}
            />
          )}

          {/* Merchant: dedicated login gate -> Merchant Portal */}
          {(route === "/login/merchant" ||
            (route === "/merchant" && !authedRoles.merchant)) && (
            <LoginView
              role="merchant"
              onSuccess={(target, auth) => {
                if (auth) setMerchantAuth(auth);
                handleLoginSuccess("merchant", target);
              }}
            />
          )}
          {route === "/merchant" && authedRoles.merchant && (
            <MerchantView merchant={merchantAuth} />
          )}

          {/* Courier: dedicated login gate -> Courier PWA */}
          {(route === "/login/courier" ||
            (route === "/courier" && !authedRoles.courier)) && (
            <LoginView
              role="courier"
              onSuccess={(target, auth) => {
                if (auth) setCourierAuth(auth);
                handleLoginSuccess("courier", target);
              }}
            />
          )}
          {route === "/courier" && authedRoles.courier && (
            <CourierView courier={courierAuth} />
          )}

          {/* Admin: dedicated login gate -> Admin Dashboard */}
          {(route === "/login/admin" ||
            (route === "/admin" && !authedRoles.admin)) && (
            <LoginView
              role="admin"
              onSuccess={(target, auth) => {
                if (auth) setStaffAuth(auth);
                handleLoginSuccess("admin", target);
              }}
            />
          )}
          {route === "/admin" && authedRoles.admin && <AdminView />}

          {/* Operations Monitor: dedicated login gate -> Ops & Monitoring Dashboard */}
          {(route === "/login/ops" ||
            (route === "/ops" && !authedRoles.ops)) && (
            <LoginView
              role="ops"
              onSuccess={(target, auth) => {
                if (auth) setStaffAuth(auth);
                handleLoginSuccess("ops", target);
              }}
            />
          )}
          {route === "/ops" && authedRoles.ops && <OpsMonitorView staff={staffAuth} />}
        </Suspense>
      )}
      </NotificationProvider>
    </ThemeProvider>
  );
}
