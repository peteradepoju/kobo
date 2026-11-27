// Loan arithmetic. Pure functions, so the schedule shown on screen, the one the plan feed
// publishes and the one the tests check are all the same arithmetic.

import { addDays, addMonths, parseYmd } from "./dates";
import type { Loan } from "./model";

export type Terms = Pick<Loan, "principal" | "interestType" | "interestValue" | "startDate" | "frequency" | "installments" | "firstDue"> & { kind?: Loan["kind"] };

const monthsBetween = (a: string, b: string) =>
  Math.max(1, Math.round((parseYmd(b).getTime() - parseYmd(a).getTime()) / (30.44 * 864e5)));

/** The due date of each repayment. For something owed, the single pay-by date ("" when there is none). */
export function dueDates(t: Terms): string[] {
  if (t.kind === "owe") return [t.firstDue ?? ""];
  const n = t.frequency === "once" ? 1 : Math.max(1, t.installments);
  // Monthly repayments stay on the day of the month the loan is anchored to, so a loan taken
  // on the 31st is due on the 31st again in March, not on the 28th for ever after February.
  const anchor = Number((t.firstDue ?? t.startDate).slice(8, 10)) || 1;
  const first = t.firstDue ?? (t.frequency === "weekly" ? addDays(t.startDate, 7) : addMonths(t.startDate, 1, anchor));
  return Array.from({ length: n }, (_, i) =>
    t.frequency === "weekly" ? addDays(first, i * 7) : t.frequency === "monthly" ? addMonths(first, i, anchor) : first);
}

/** How long the loan runs, in months — what "% per month" interest is charged on. */
export function termMonths(t: Terms): number {
  const d = dueDates(t);
  return monthsBetween(t.startDate, d[d.length - 1] || t.startDate);
}

export function interestOf(t: Terms): number {
  if (t.kind === "owe") return 0;
  const p = Number(t.principal) || 0, v = Number(t.interestValue) || 0;
  switch (t.interestType) {
    case "monthlyPercent": return Math.round(p * (v / 100) * termMonths(t) * 100) / 100;
    case "totalPercent": return Math.round(p * (v / 100) * 100) / 100;
    case "amount": return v;
    default: return 0;
  }
}

export interface ScheduleRow { due: string; amount: number; paid: number; status: "paid" | "part" | "due" | "overdue" }
export interface LoanState {
  interest: number; total: number; each: number; remaining: number; paid: number;
  schedule: ScheduleRow[]; next: ScheduleRow | null; overdue: boolean; done: boolean;
}

/** Totals and the repayment schedule, given what has been paid so far. */
export function loanState(t: Terms, paid: number, today: string): LoanState {
  const interest = interestOf(t);
  const total = Math.round(((Number(t.principal) || 0) + interest) * 100) / 100;
  const dates = dueDates(t);
  const each = Math.round((total / dates.length) * 100) / 100;
  let left = paid;
  const schedule: ScheduleRow[] = dates.map((due, i) => {
    // The last instalment carries the rounding, so the parts always add up to the total.
    const amount = i === dates.length - 1 ? Math.round((total - each * (dates.length - 1)) * 100) / 100 : each;
    const got = Math.min(amount, Math.max(0, left));
    left -= got;
    const late = !!due && due < today;
    // A part-paid instalment reads as "part"; money owed past its pay-by date is overdue even after a deposit.
    const status: ScheduleRow["status"] = got >= amount - 0.005 ? "paid"
      : late && (t.kind === "owe" || got <= 0) ? "overdue"
      : got > 0 ? "part" : "due";
    return { due, amount, paid: got, status };
  });
  const next = schedule.find(r => r.status !== "paid") ?? null;
  const remaining = Math.max(0, Math.round((total - paid) * 100) / 100);
  return { interest, total, each, remaining, paid, schedule, next, overdue: schedule.some(r => r.status === "overdue"), done: remaining <= 0.005 };
}

export function interestLabel(l: Pick<Loan, "interestType" | "interestValue">): string {
  const v = Number(l.interestValue);
  return l.interestType === "monthlyPercent" ? `${v}% a month`
    : l.interestType === "totalPercent" ? `${v}% flat`
    : l.interestType === "amount" ? "fixed amount" : "no interest";
}
