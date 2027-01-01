// Looking forward instead of back.
//
// Budgets and charts answer "where did it go". They cannot answer the question that actually
// keeps people awake: will there be enough in May, when the rent and the school fees land in
// the same month? That needs the things already in Kobo — the bills with their due dates, the
// repayments still owed — projected forward and added up month by month.
//
// Two honesties hold this together. Everything it knows about is named, so a month that looks
// fine because Kobo has never heard of your rent says so. And everyday spending is not
// guessed at: it is your own recent spending, with the bills and repayments taken out so they
// are not counted twice.

import { duesBetween, isPaid } from "./bill-math";
import { paidOn } from "./compute";
import { addMonths, monthOf, shiftMonth, today as todayFn } from "./dates";
import { loanState } from "./loan-math";
import { convert, type Rates } from "./money";
import type { Bill, Loan, LoanPayment, Settings, Transaction } from "./model";

export interface DueThing {
  kind: "bill" | "loan";
  id: string;
  name: string;
  due: string;
  /** In the main currency. */
  amount: number;
  overdue: boolean;
}

export interface ForecastMonth {
  month: string;
  /** What you start the month with: last month's close. */
  opening: number;
  income: number;
  bills: number;
  repayments: number;
  /** Everyday spending that isn't a bill or a repayment. */
  everyday: number;
  /** Money the plan sets aside each month. Nothing when there is no plan to say so. */
  savings: number;
  out: number;
  closing: number;
  /** The individual bills and repayments behind `bills` and `repayments`. */
  due: DueThing[];
}

export interface Forecast {
  months: ForecastMonth[];
  /**
   * The hardest month to get through: the one where the least is left over after everything
   * due in it. This is not the same as the month holding the least cash — while the balance
   * is climbing, that is always the first month, which tells you nothing.
   */
  tightest: ForecastMonth | null;
  /** The low point of the balance itself: how close to the bone it gets, and when. */
  lowest: ForecastMonth | null;
  /** The first month that ends below zero, if any. */
  shortfall: ForecastMonth | null;
  /** Bills and repayments falling in the whole window — what has to be found, whatever else happens. */
  totalDue: number;
  /** Where the everyday figure came from. */
  basis: "plan" | "history";
  /** With "history": how many finished months it averaged. */
  basedOnMonths: number;
  /** True when no income is set, so the projection can only fall. */
  noIncome: boolean;
}

const n = (v: unknown) => Number(v) || 0;

/**
 * Everyday spending: the mean of whole past months, counting only what wasn't tied to a bill
 * or a loan. The current month is left out — it is half-finished, and would drag the average
 * down every time the forecast is opened early in the month.
 */
export function everydayAverage(tx: Transaction[], base: string, rates: Rates, today = todayFn(), window = 3): { amount: number; months: number } {
  const thisMonth = monthOf(today);
  const totals = new Map<string, number>();
  for (let i = 1; i <= window; i++) totals.set(shiftMonth(thisMonth, -i), 0);
  for (const t of tx) {
    if (t.kind !== "expense" || t.billId || t.loanId) continue;
    const m = monthOf(t.day);
    if (!totals.has(m)) continue;
    totals.set(m, (totals.get(m) ?? 0) + (convert(n(t.amount), t.currency, base, rates) ?? 0));
  }
  // Months before you started using Kobo aren't zero-spending months; they're unknown.
  const used = [...totals.entries()].filter(([m]) => tx.some(t => monthOf(t.day) === m));
  if (!used.length) return { amount: 0, months: 0 };
  return { amount: used.reduce((a, [, v]) => a + v, 0) / used.length, months: used.length };
}

export interface ForecastInput {
  months?: number;
  today?: string;
  /** Cash available right now (compute.balance().available). */
  available: number;
  settings: Pick<Settings, "base" | "rates" | "income" | "incomeCurrency">;
  bills: Bill[];
  loans: Loan[];
  payments: LoanPayment[];
  transactions: Transaction[];
  /**
   * What the plan expects to spend and set aside each month. Given this, the forecast follows
   * intent rather than habit — but only the part of the plan nothing has committed yet, since
   * bills and repayments are already placed here by their own due dates.
   */
  plan?: { everyday: number; savings: number } | null;
}

export function forecast({ months = 12, today = todayFn(), available, settings, bills, loans, payments, transactions, plan = null }: ForecastInput): Forecast {
  const { base, rates } = settings;
  const income = convert(n(settings.income), settings.incomeCurrency || base, base, rates) ?? 0;
  const history = everydayAverage(transactions, base, rates, today);
  const everydaySpend = plan ? plan.everyday : history.amount;
  const savingsSpend = plan ? plan.savings : 0;
  const thisMonth = monthOf(today);

  // Everything still owed, by the month it falls in. Anything already overdue is treated as
  // this month's problem rather than quietly dropped.
  const perMonth = new Map<string, DueThing[]>();
  const put = (m: string, d: DueThing) => perMonth.set(m, [...(perMonth.get(m) ?? []), d]);
  const lastMonth = shiftMonth(thisMonth, months - 1);
  const horizon = `${lastMonth}-31`;

  for (const b of bills) {
    if (b.archived) continue;
    // A year back catches the ones that slipped; they still have to be paid.
    for (const due of duesBetween(b, addMonths(today, -12), horizon)) {
      if (isPaid(b, due)) continue;
      const m = monthOf(due) < thisMonth ? thisMonth : monthOf(due);
      if (m > lastMonth) continue;
      put(m, { kind: "bill", id: b.id, name: b.name, due, amount: convert(n(b.amount), b.currency, base, rates) ?? 0, overdue: due < today });
    }
  }

  for (const l of loans) {
    // Money you lent is theirs to repay: hoping for it is not a plan, so it isn't counted.
    if (l.closed || l.direction !== "borrowed") continue;
    const state = loanState(l, paidOn(payments, l.id), today);
    if (state.done) continue;
    for (const row of state.schedule) {
      if (row.status === "paid" || !row.due) continue;
      const m = monthOf(row.due) < thisMonth ? thisMonth : monthOf(row.due);
      if (m > lastMonth) continue;
      const left = Math.round((row.amount - row.paid) * 100) / 100;
      put(m, {
        kind: "loan", id: l.id,
        name: l.kind === "owe" ? `${l.counterparty}${l.note ? ` · ${l.note}` : ""}` : `${l.counterparty} repayment`,
        due: row.due, amount: convert(left, l.currency, base, rates) ?? 0, overdue: row.status === "overdue",
      });
    }
  }

  const out: ForecastMonth[] = [];
  let opening = available;
  for (let i = 0; i < months; i++) {
    const month = shiftMonth(thisMonth, i);
    const due = (perMonth.get(month) ?? []).sort((a, b) => a.due.localeCompare(b.due));
    const billsTotal = due.filter(d => d.kind === "bill").reduce((a, d) => a + d.amount, 0);
    const loansTotal = due.filter(d => d.kind === "loan").reduce((a, d) => a + d.amount, 0);
    const spend = billsTotal + loansTotal + everydaySpend + savingsSpend;
    const closing = opening + income - spend;
    out.push({ month, opening, income, bills: billsTotal, repayments: loansTotal, everyday: everydaySpend, savings: savingsSpend, out: spend, closing, due });
    opening = closing;
  }

  const surplus = (m: ForecastMonth) => m.income - m.out;
  const tightest = out.length ? out.reduce((a, b) => (surplus(b) < surplus(a) ? b : a)) : null;
  const lowest = out.length ? out.reduce((a, b) => (b.closing < a.closing ? b : a)) : null;
  return {
    months: out,
    tightest,
    lowest,
    totalDue: out.reduce((a, m) => a + m.bills + m.repayments, 0),
    shortfall: out.find(m => m.closing < 0) ?? null,
    basis: plan ? "plan" : "history",
    basedOnMonths: history.months,
    noIncome: income <= 0,
  };
}
