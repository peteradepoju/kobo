// Adding it all up. Every total here converts each record from its own currency into your
// main currency and counts what it couldn't convert, so a missing exchange rate shows as a
// warning instead of quietly making the numbers wrong.

import { daysInMonth, monthOf, shiftMonth } from "./dates";
import { loanState } from "./loan-math";
import { convert, type Rates } from "./money";
import type { Entry, Loan, LoanPayment, Place, Transaction } from "./model";

const n = (v: unknown) => Number(v) || 0;

export interface MonthSummary {
  month: string;
  income: number;
  expense: number;
  /** Deposits minus withdrawals (interest stays inside savings). */
  saved: number;
  /** Records in a currency with no rate, so left out of the totals above. */
  missing: number;
  /** The part of `income` that is borrowed money, not earnings. */
  borrowed: number;
  byCategory: Map<string, number>;
  byDay: Map<string, number>;
  tx: Transaction[];
}

export function summarize(month: string, tx: Transaction[], places: Place[], entries: Entry[], base: string, rates: Rates): MonthSummary {
  let income = 0, expense = 0, saved = 0, missing = 0, borrowed = 0;
  const byCategory = new Map<string, number>(), byDay = new Map<string, number>();
  const list = tx.filter(t => monthOf(t.day) === month);
  for (const t of list) {
    const v = convert(n(t.amount), t.currency, base, rates);
    if (v === null) { missing++; continue; }
    if (t.kind === "income") {
      income += v;
      if (t.loanId && t.category === "Loan received") borrowed += v;
    } else {
      expense += v;
      byCategory.set(t.category, (byCategory.get(t.category) ?? 0) + v);
      byDay.set(t.day, (byDay.get(t.day) ?? 0) + v);
    }
  }
  const cur = new Map(places.map(p => [p.id, p.currency]));
  for (const e of entries) {
    if (monthOf(e.day) !== month || e.kind === "interest") continue;
    const v = convert(n(e.amount), cur.get(e.placeId) ?? base, base, rates);
    if (v === null) { missing++; continue; }
    saved += e.kind === "deposit" ? v : -v;
  }
  return { month, income, expense, saved, missing, borrowed, byCategory, byDay, tx: list };
}

/** The last `count` months ending at `month`, oldest first. */
export function monthsBack(month: string, count: number, tx: Transaction[], places: Place[], entries: Entry[], base: string, rates: Rates): MonthSummary[] {
  return Array.from({ length: count }, (_, i) => summarize(shiftMonth(month, i - (count - 1)), tx, places, entries, base, rates));
}

/**
 * Money you can actually spend, across all time: what you started with, plus everything in,
 * minus everything out, minus what has moved into savings (interest stays in savings).
 */
export function balance(tx: Transaction[], places: Place[], entries: Entry[], base: string, rates: Rates, opening = 0) {
  let income = 0, expense = 0, toSavings = 0, missing = 0;
  for (const t of tx) {
    const v = convert(n(t.amount), t.currency, base, rates);
    if (v === null) { missing++; continue; }
    if (t.kind === "income") income += v; else expense += v;
  }
  const cur = new Map(places.map(p => [p.id, p.currency]));
  for (const e of entries) {
    if (e.kind === "interest") continue;
    const v = convert(n(e.amount), cur.get(e.placeId) ?? base, base, rates);
    if (v === null) { missing++; continue; }
    toSavings += e.kind === "deposit" ? v : -v;
  }
  const start = n(opening);
  return { available: start + income - expense - toSavings, start, income, expense, toSavings, missing };
}

/** Balance of one savings place, in that place's own currency. */
export function placeBalance(entries: Entry[], placeId: string): number {
  let b = 0;
  for (const e of entries) if (e.placeId === placeId) b += e.kind === "withdrawal" ? -n(e.amount) : n(e.amount);
  return b;
}

/** Every unarchived savings place added up in your main currency. */
export function savingsTotal(places: Place[], entries: Entry[], base: string, rates: Rates) {
  let total = 0, missing = 0;
  const balances = new Map<string, number>();
  for (const e of entries) balances.set(e.placeId, (balances.get(e.placeId) ?? 0) + (e.kind === "withdrawal" ? -n(e.amount) : n(e.amount)));
  for (const p of places) {
    if (p.archived) continue;
    const v = convert(balances.get(p.id) ?? 0, p.currency, base, rates);
    if (v === null) missing++; else total += v;
  }
  return { total, missing, balances };
}

export const paidOn = (payments: LoanPayment[], loanId: string) =>
  payments.filter(p => p.loanId === loanId).reduce((a, p) => a + n(p.amount), 0);

export interface OwingRow { loan: Loan; state: ReturnType<typeof loanState>; left: number }

/** Everything still open, with totals in your main currency: what you owe, and what you're owed. */
export function owing(loans: Loan[], payments: LoanPayment[], base: string, rates: Rates, today: string) {
  const rows: OwingRow[] = loans.map(loan => {
    const state = loanState(loan, paidOn(payments, loan.id), today);
    return { loan, state, left: convert(state.remaining, loan.currency, base, rates) ?? 0 };
  });
  const open = rows.filter(r => !r.loan.closed && !r.state.done);
  const mine = open.filter(r => r.loan.direction === "borrowed");
  const sum = (xs: OwingRow[]) => xs.reduce((a, r) => a + r.left, 0);
  const next = mine.filter(r => r.state.next?.due).sort((a, b) => a.state.next!.due.localeCompare(b.state.next!.due))[0] ?? null;
  return {
    rows, open, next,
    owe: sum(mine),
    oweLoans: sum(mine.filter(r => r.loan.kind !== "owe")),
    oweOther: sum(mine.filter(r => r.loan.kind === "owe")),
    owed: sum(open.filter(r => r.loan.direction === "lent")),
    count: mine.length,
    overdue: mine.some(r => r.state.overdue),
  };
}

/** Short lines for the overview: only things worth saying, at most five. */
export function insights(s: MonthSummary, prev: MonthSummary, budgets: { category: string; amount: number }[], fmt: (v: number) => string, today: string): string[] {
  const out: string[] = [];
  const isNow = s.month === monthOf(today);
  const daysLeft = daysInMonth(s.month) - Number(today.slice(8, 10));
  for (const b of budgets) {
    const spent = s.byCategory.get(b.category) ?? 0, limit = n(b.amount);
    if (!limit) continue;
    const pct = Math.round((spent / limit) * 100);
    if (pct >= 100) out.push(`${b.category}: ${fmt(spent)} spent, ${fmt(spent - limit)} over your ${fmt(limit)} budget.`);
    else if (pct >= 80 && isNow) out.push(`${b.category}: ${pct}% of the budget used with ${daysLeft} day${daysLeft === 1 ? "" : "s"} to go.`);
  }
  if (prev.expense > 0 && s.expense > 0) {
    const d = Math.round(((s.expense - prev.expense) / prev.expense) * 100);
    if (Math.abs(d) >= 10) out.push(`Spending is ${d > 0 ? "up" : "down"} ${Math.abs(d)}% on last month${isNow ? " so far" : ""}.`);
  }
  if (s.borrowed > 0) out.push(`${fmt(s.borrowed)} of this month's money in is borrowed. It has to go back, so it isn't earnings.`);
  const top = [...s.byCategory].sort((a, b) => b[1] - a[1])[0];
  if (top && s.expense > 0) out.push(`Biggest category: ${top[0]} (${Math.round((top[1] / s.expense) * 100)}% of spending).`);
  if (s.income > 0 && s.saved > 0) {
    const pct = Math.round((s.saved / s.income) * 100);
    out.push(`You saved ${pct}% of what came in. ${pct >= 20 ? "That's a strong month." : "A common target is 20%."}`);
  }
  if (isNow && s.expense > 0) {
    const day = daysInMonth(s.month) - daysLeft;
    if (day >= 5) out.push(`At this pace you'll spend about ${fmt((s.expense / day) * daysInMonth(s.month))} this month.`);
  }
  return out.slice(0, 5);
}

export function toCsv(rows: (string | number | null)[][]): string {
  return rows.map(r => r.map(c => {
    const s = c === null ? "" : String(c);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(",")).join("\n");
}

/** Saves text to this device as a file. A BOM keeps Excel happy with ₦ and accents. */
export function downloadText(name: string, text: string, type = "text/csv;charset=utf-8") {
  downloadBlob(name, new Blob([type.startsWith("text/csv") ? "﻿" + text : text], { type }));
}
export function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
