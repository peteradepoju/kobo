// A short tap you feel rather than see. Android gives it to you through the browser; iOS
// doesn't, and silently does nothing, which is fine — nothing here depends on it.

let on = (() => { try { return localStorage.getItem("kobo:haptics") !== "0"; } catch { return true; } })();
export const hapticsOn = () => on;
export function setHaptics(v: boolean) {
  on = v;
  try { localStorage.setItem("kobo:haptics", v ? "1" : "0"); } catch {}
}

/** `tap` for a key or a chip, `bump` for something saved, `warn` for something refused. */
export function buzz(kind: "tap" | "bump" | "warn" = "tap") {
  if (!on) return;
  try { navigator.vibrate?.(kind === "tap" ? 8 : kind === "bump" ? [12, 40, 12] : [30, 60, 30]); } catch { /* not supported */ }
}
