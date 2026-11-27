// Recurring bills: rent, subscriptions, data, school fees. A bill holds its first due date
// and how often it comes round; the dates themselves are worked out, never stored, so
// changing "every month" to "every quarter" fixes the whole future at once.

import { addDays, addMonths, today as todayFn } from "./dates";
import type { Bill } from "./model";

export const STEPS = [
  ["month", "Every month"], ["week", "Every week"], ["quarter", "Every 3 months"], ["year", "Every year"], ["once", "One-off"],
] as const;
export const stepLabel = (e: Bill["every"]) => STEPS.find(([k]) => k === e)?.[1] ?? e;

/**
 * The nth due date of a bill, counting from its start. Monthly bills keep the day of the
 * month they started on, so rent due on the 31st doesn't slide to the 28th after February.
 */
export function dueAt(bill: Pick<Bill, "every" | "start">, n: number): string {
  const anchor = Number(bill.start.slice(8, 10)) || 1;
  switch (bill.every) {
    case "week": return addDays(bill.start, n * 7);
    case "month": return addMonths(bill.start, n, anchor);
    case "quarter": return addMonths(bill.start, n * 3, anchor);
    case "year": return addMonths(bill.start, n * 12, anchor);
    default: return bill.start;
  }
}

/** Every due date from `from` to `to` inclusive (and never past the bill's end date). */
export function duesBetween(bill: Pick<Bill, "every" | "start" | "until">, from: string, to: string): string[] {
  const out: string[] = [];
  const limit = bill.until && bill.until < to ? bill.until : to;
  for (let n = 0; n < 600; n++) {
    const d = dueAt(bill, n);
    if (d > limit) break;
    if (d >= from) out.push(d);
    if (bill.every === "once") break;
  }
  return out;
}

export const isPaid = (bill: Pick<Bill, "paid">, due: string) => bill.paid.some(p => p.due === due);

/**
 * What this bill is waiting for: the oldest unpaid due date up to today (so a missed one
 * keeps showing), else the next one coming. Null when the bill has run out.
 */
export function nextDue(bill: Pick<Bill, "every" | "start" | "until" | "paid">, today = todayFn()): { due: string; overdue: boolean } | null {
  for (let n = 0; n < 600; n++) {
    const d = dueAt(bill, n);
    if (bill.until && d > bill.until) return null;
    if (!isPaid(bill, d)) return { due: d, overdue: d < today };
    if (bill.every === "once") return null;
  }
  return null;
}

/** Unpaid due dates on or before today — what "overdue" means on the bills screen. */
export function missed(bill: Pick<Bill, "every" | "start" | "until" | "paid">, today = todayFn()): string[] {
  const out: string[] = [];
  for (let n = 0; n < 600; n++) {
    const d = dueAt(bill, n);
    if (d > today || (bill.until && d > bill.until)) break;
    if (!isPaid(bill, d)) out.push(d);
    if (bill.every === "once") break;
  }
  return out;
}

/** What a bill costs over a month, for "your bills add up to…" (quarters and years spread out). */
export function monthlyCost(bill: Pick<Bill, "every" | "amount">): number {
  const a = Number(bill.amount) || 0;
  switch (bill.every) {
    case "week": return (a * 52) / 12;
    case "month": return a;
    case "quarter": return a / 3;
    case "year": return a / 12;
    default: return 0;
  }
}
