import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { flush, loadStore } from "./lib/store";
import { startSync } from "./lib/sync";
import { startLifeOs } from "./lib/lifeos";
import { startLock } from "./lib/lock";
import { startReminders } from "./lib/notify";
import { refreshRatesIfStale } from "./lib/rates";
import { applyTheme } from "./lib/theme";

// GitHub Pages serves 404.html for deep links; it stashes the path, and this puts it back.
try {
  const p = sessionStorage.getItem("kobo:redirect");
  if (p) { sessionStorage.removeItem("kobo:redirect"); history.replaceState(null, "", p); }
} catch {}

applyTheme();
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme());

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);

// The lock has to know the PIN before the first screen draws, so everything waits for the
// stored data — which is on the device, so it's a moment, not a wait.
void loadStore().then(() => {
  startLock();
  startSync();
  startLifeOs();
  startReminders();
  void refreshRatesIfStale();
});

addEventListener("pagehide", () => { void flush(); });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") void flush(); });

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + "sw.js", { scope: import.meta.env.BASE_URL }).catch(() => {});
}
