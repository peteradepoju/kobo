// Reminders while Kobo is open, or installed and running in the background. There is no
// server, so nothing can be pushed to a closed app — that is what the plan feed is for, and
// what the text in Settings says, rather than promising alerts that would never arrive.

import { duesBetween, isPaid } from "./bill-math";
import { paidOn } from "./compute";
import { addDays, moment, plainDay, today as todayFn } from "./dates";
import { loanState } from "./loan-math";
import { money } from "./money";
import { all, settings, subscribe } from "./store";

type Toast = (title: string, body: string, url?: string) => void;
let toast: Toast = () => {};
export function setToaster(t: Toast) { toast = t; }

const firedKey = "kobo:fired";
function fired(): Record<string, number> { try { return JSON.parse(localStorage.getItem(firedKey) ?? "{}"); } catch { return {}; } }
function markFired(k: string) {
  const f = fired();
  f[k] = Date.now();
  for (const [key, at] of Object.entries(f)) if (Date.now() - at > 7 * 86400_000) delete f[key];
  try { localStorage.setItem(firedKey, JSON.stringify(f)); } catch {}
}

export const canNotify = () => typeof Notification !== "undefined";
export async function askPermission(): Promise<NotificationPermission> {
  if (!canNotify()) return "denied";
  return Notification.permission === "default" ? Notification.requestPermission() : Notification.permission;
}

async function show(key: string, title: string, body: string, url: string) {
  if (fired()[key]) return;
  markFired(key);
  toast(title, body, url);
  if (!canNotify() || Notification.permission !== "granted" || document.visibilityState === "visible") return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const opts = {
      body, tag: key,
      icon: import.meta.env.BASE_URL + "icon-192.png",
      badge: import.meta.env.BASE_URL + "icon-192.png",
      data: { url: import.meta.env.BASE_URL + url.replace(/^\//, "") },
    };
    if (reg) await reg.showNotification(title, opts); else new Notification(title, opts);
  } catch { /* some browsers refuse; the in-app message was shown */ }
}

export interface Due { key: string; at: number; title: string; body: string; url: string }

/** Everything worth a nudge in the next day and a half, soonest first. */
export function upcoming(now = Date.now(), today = todayFn()): Due[] {
  const out: Due[] = [];
  if (!settings().notifyOn) return out;
  const horizon = now + 36 * 3600_000;

  for (const b of all("bills")) {
    if (b.archived || !b.remind) continue;
    for (const due of duesBetween(b, addDays(today, -31), addDays(today, 14))) {
      if (isPaid(b, due)) continue;
      const at = moment(addDays(due, -Math.max(0, b.remindDays)), "09:00").getTime();
      if (at > now - 10 * 60_000 && at < horizon) {
        out.push({
          key: `bill:${b.id}:${due}`,
          at,
          title: `${b.name} ${money(Number(b.amount) || 0, b.currency)}`,
          body: due <= today ? `Due ${due === today ? "today" : plainDay(due)}` : `Due ${plainDay(due)}`,
          url: "/bills",
        });
      }
    }
  }

  const payments = all("payments");
  for (const l of all("loans")) {
    if (l.closed || !l.remind || l.direction !== "borrowed") continue;
    const state = loanState(l, paidOn(payments, l.id), today);
    if (state.done) continue;
    for (const row of state.schedule) {
      if (row.status === "paid" || !row.due) continue;
      const at = moment(addDays(row.due, -1), "09:00").getTime();
      if (at > now - 10 * 60_000 && at < horizon) {
        out.push({
          key: `loan:${l.id}:${row.due}`,
          at,
          title: l.kind === "owe" ? `Pay ${l.counterparty}` : `Loan repayment: ${l.counterparty}`,
          body: `${money(Math.round((row.amount - row.paid) * 100) / 100, l.currency)} due ${plainDay(row.due)}`,
          url: "/loans",
        });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

let timer: ReturnType<typeof setTimeout> | null = null;
function schedule() {
  if (timer) clearTimeout(timer);
  const now = Date.now();
  const list = upcoming(now);
  const f = fired();
  for (const u of list) if (u.at <= now && !f[u.key] && now - u.at < 12 * 3600_000) void show(u.key, u.title, u.body, u.url);
  const next = list.find(u => u.at > now);
  const wait = next ? Math.min(next.at - now + 200, 15 * 60_000) : 15 * 60_000;
  timer = setTimeout(schedule, Math.max(1000, wait));
}

let started = false;
export function startReminders() {
  if (started) return;
  started = true;
  let pending: ReturnType<typeof setTimeout> | null = null;
  subscribe(() => { if (pending) clearTimeout(pending); pending = setTimeout(schedule, 500); });
  document.addEventListener("visibilitychange", schedule);
  schedule();
}
