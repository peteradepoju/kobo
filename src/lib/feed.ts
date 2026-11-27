// The plan feed: what Kobo owes the rest of your week, in the small JSON shape Cadence's hub
// already reads from any app. One item per thing to pay, with the date it is actually due —
// so the planner does the nudging and Kobo doesn't have to pretend to be a reminder service.
//
//   { "id": "bill:ab12:2026-12-01", "title": "Pay DStv ₦24,500", "due": "2026-12-01",
//     "kind": "payment", "project": "Money", "url": "https://…/kobo/bills" }

import { duesBetween, isPaid } from "./bill-math";
import { paidOn } from "./compute";
import { addDays, today as todayFn } from "./dates";
import { loanState } from "./loan-math";
import { money } from "./money";
import { all } from "./store";

export interface FeedItem {
  id: string; title: string; due: string; kind: "payment"; project: string;
  url: string; notes?: string; priority?: number;
}

/** Where this copy of Kobo lives, so an item can link back to the right screen. */
export const siteUrl = () => {
  try { return new URL(import.meta.env.BASE_URL, location.origin).href.replace(/\/$/, ""); }
  catch { return ""; }
};

/** Bills and loan repayments due between today and `days` ahead, plus anything already missed. */
export function buildFeed(days = 60, today = todayFn()): FeedItem[] {
  const out: FeedItem[] = [];
  const to = addDays(today, days);
  const site = siteUrl();
  // Missed payments matter more than future ones, so the window starts a month back.
  const from = addDays(today, -31);

  for (const b of all("bills")) {
    if (b.archived) continue;
    for (const due of duesBetween(b, from, to)) {
      if (isPaid(b, due)) continue;
      out.push({
        id: `bill:${b.id}:${due}`,
        title: `Pay ${b.name} ${money(Number(b.amount) || 0, b.currency)}`,
        due, kind: "payment", project: "Money", url: `${site}/bills`,
        notes: b.note ?? undefined,
        priority: due < today ? 1 : 2,
      });
    }
  }

  const payments = all("payments");
  for (const l of all("loans")) {
    if (l.closed || l.direction !== "borrowed") continue;
    const state = loanState(l, paidOn(payments, l.id), today);
    if (state.done) continue;
    for (const row of state.schedule) {
      if (row.status === "paid" || !row.due || row.due < from || row.due > to) continue;
      const left = Math.round((row.amount - row.paid) * 100) / 100;
      out.push({
        id: `loan:${l.id}:${row.due}`,
        title: l.kind === "owe"
          ? `Pay ${l.counterparty} ${money(left, l.currency)}${l.note ? ` (${l.note})` : ""}`
          : `Loan repayment: ${l.counterparty} ${money(left, l.currency)}`,
        due: row.due, kind: "payment", project: "Money", url: `${site}/loans`,
        notes: l.note ?? undefined,
        priority: row.status === "overdue" ? 1 : 2,
      });
    }
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}
