import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import { App } from "./App.tsx";
import { setupPwa } from "./utils/pwa.ts";

setupPwa();

declare global {
  interface Window {
    __bootSplash?: boolean;
  }
}
const rootEl = document.getElementById("root");
window.__bootSplash = Boolean(rootEl?.querySelector("[data-boot-splash]"));
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
