// Exchange rates, as "naira per one unit" (USD → 1520). Kobo has no server, so the daily
// feed is fetched straight from the browser: open.er-api.com, free and no key, which sends
// nothing about you. Any rate you type yourself wins and is never overwritten — the rate you
// actually get (parallel market) is rarely the official one.

import { settings, setSettings } from "./store";

const FEED = "https://open.er-api.com/v6/latest/NGN";

interface FeedBody { result?: string; rates?: Record<string, number>; time_last_update_utc?: string }

/** Naira per unit, from the feed's "units per naira". */
export function perNaira(rates: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [code, r] of Object.entries(rates)) {
    if (r > 0 && code !== "NGN") out[code] = Math.round((1 / r) * 100) / 100;
  }
  return out;
}

export class RatesError extends Error {}

/** Fetches today's rates and keeps the ones you set by hand. Returns how many changed. */
export async function fetchRates(fetcher: typeof fetch = fetch): Promise<number> {
  let body: FeedBody;
  try {
    const res = await fetcher(FEED, { cache: "no-store" });
    if (!res.ok) throw new RatesError(`The rates feed answered ${res.status}.`);
    body = (await res.json()) as FeedBody;
  } catch (e) {
    if (e instanceof RatesError) throw e;
    throw new RatesError("Couldn't reach the rates feed. Check your connection, or type the rates you want.");
  }
  if (body.result !== "success" || !body.rates) throw new RatesError("The rates feed sent something unexpected.");
  const s = settings();
  const fresh = perNaira(body.rates);
  const rates = { ...s.rates };
  let changed = 0;
  for (const [code, v] of Object.entries(fresh)) {
    if (s.manualRates[code]) continue; // yours stays yours
    if (rates[code] !== v) { rates[code] = v; changed++; }
  }
  setSettings({ rates, ratesUpdated: new Date().toISOString() });
  return changed;
}

/** Once a day at most, and only if you've left the daily feed on. */
export async function refreshRatesIfStale(): Promise<void> {
  const s = settings();
  if (!s.ratesAuto) return;
  const today = new Date().toISOString().slice(0, 10);
  if (s.ratesUpdated?.slice(0, 10) === today) return;
  if (!navigator.onLine) return;
  try { await fetchRates(); } catch { /* the old rates still work; Settings shows when they're from */ }
}

export function setManualRate(code: string, value: number | null) {
  const s = settings();
  const rates = { ...s.rates }, manual = { ...s.manualRates };
  if (value === null) { delete manual[code]; } else { rates[code] = value; manual[code] = true; }
  setSettings({ rates, manualRates: manual });
}
