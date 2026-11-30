// Taking your money out of Kobo: a full backup you can import again, and plain CSV for a
// spreadsheet. Kobo's own backup uses the same shape Selah's export does, so one importer
// reads both and a backup from either app can always be opened by the other.

import { toCsv, downloadText, placeBalance, paidOn } from "./compute";
import { loanState } from "./loan-math";
import { duesBetween, isPaid, stepLabel } from "./bill-math";
import { today as todayFn, monthLabel } from "./dates";
import { convert, methodLabel, type Rates } from "./money";
import { all, settings } from "./store";
import type { Transaction } from "./model";

export const BACKUP_FORMAT = "kobo.money-backup/1";

/** Everything Kobo holds, in the shape its importer reads. */
export function buildBackup() {
  const s = settings();
  const t = (x: { day: string; time: string | null }) => `${x.day}T${x.time ?? "12:00"}:00`;
  return {
    format: BACKUP_FORMAT,
    app: "kobo",
    exported_at: new Date().toISOString(),
    settings: {
      base: s.base,
      rates: { rates: s.rates, manual: s.manualRates, updated: s.ratesUpdated },
      categories: { expense: s.ownExpense, income: s.ownIncome, hidden: s.hiddenCategories, emoji: s.categoryEmoji, renames: s.categoryRenames },
      opening: s.opening ? { amount: s.opening, currency: s.base } : null,
    },
    // Written with Selah's column names, so either app can read either file.
    transactions: all("transactions").map(x => ({
      id: x.id, kind: x.kind, amount: x.amount, currency: x.currency, category: x.category, method: x.method,
      note: x.note, occurred_at: new Date(t(x)).toISOString(), time_known: !!x.time, loan_id: x.loanId, bill_id: x.billId,
    })),
    budgets: all("budgets").map(x => ({ id: x.id, category: x.category, amount: x.amount })),
    savings_places: all("places").map(x => ({
      id: x.id, name: x.name, kind: x.kind, currency: x.currency, description: x.description,
      goal: x.goal, goal_date: x.goalDate, archived_at: x.archived ? new Date().toISOString() : null,
    })),
    savings_entries: all("entries").map(x => ({
      id: x.id, place_id: x.placeId, kind: x.kind, amount: x.amount, note: x.note, occurred_at: new Date(t(x)).toISOString(),
    })),
    loans: all("loans").map(x => ({
      id: x.id, kind: x.kind, direction: x.direction, counterparty: x.counterparty, principal: x.principal, currency: x.currency,
      interest_type: { none: "none", monthlyPercent: "monthly_percent", totalPercent: "total_percent", amount: "amount" }[x.interestType],
      interest_value: x.interestValue, start_date: x.startDate, frequency: x.frequency, installments: x.installments,
      first_due: x.firstDue, category: x.category, note: x.note, remind: x.remind, closed_at: x.closed ? new Date().toISOString() : null,
    })),
    loan_payments: all("payments").map(x => ({
      id: x.id, loan_id: x.loanId, amount: x.amount, paid_on: x.day, note: x.note, transaction_id: x.txId,
    })),
    bills: all("bills"),
  };
}

export function downloadBackup() {
  const backup = buildBackup();
  downloadText(`kobo-backup-${backup.exported_at.slice(0, 10)}.json`, JSON.stringify(backup, null, 2), "application/json");
  return backup;
}

const rateOf = (s: { base: string; rates: Rates }) => (amount: number, currency: string) =>
  convert(amount, currency, s.base, s.rates)?.toFixed(2) ?? "";

/** Entries as a spreadsheet: one row each, with the amount in your main currency alongside. */
export function transactionsCsv(rows: Transaction[], label: string) {
  const s = settings();
  const inBase = rateOf(s);
  downloadText(`kobo-${label}.csv`, toCsv([
    ["Date", "Time", "Type", "Category", "Amount", "Currency", `Amount in ${s.base}`, "Paid by", "Note"],
    ...[...rows].sort((a, b) => `${a.day}${a.time ?? ""}`.localeCompare(`${b.day}${b.time ?? ""}`)).map(t => [
      t.day, t.time ?? "", t.kind === "income" ? "Money in" : "Money out", t.category,
      Number(t.amount), t.currency, inBase(Number(t.amount), t.currency), methodLabel(t.method), t.note ?? "",
    ]),
  ]));
}

export function savingsCsv(placeId: string) {
  const place = all("places").find(p => p.id === placeId);
  if (!place) return;
  const entries = all("entries").filter(e => e.placeId === placeId).sort((a, b) => a.day.localeCompare(b.day));
  let run = 0;
  downloadText(`kobo-savings-${place.name.replace(/\W+/g, "-").toLowerCase()}.csv`, toCsv([
    ["Date", "Time", "Type", "Amount", "Currency", "Balance after", "Note"],
    ...entries.map(e => {
      run += e.kind === "withdrawal" ? -(Number(e.amount) || 0) : Number(e.amount) || 0;
      return [e.day, e.time ?? "", e.kind, Number(e.amount), place.currency, run, e.note ?? ""];
    }),
  ]));
}

export function loansCsv() {
  const s = settings();
  const payments = all("payments");
  const today = todayFn();
  downloadText("kobo-loans.csv", toCsv([
    ["Who", "Type", "Direction", "Principal", "Interest", "Total", "Paid", "Left", "Currency", `Left in ${s.base}`, "Started", "Next due", "Status", "Note"],
    ...all("loans").map(l => {
      const st = loanState(l, paidOn(payments, l.id), today);
      return [
        l.counterparty, l.kind === "owe" ? "Owed (not a loan)" : "Loan", l.direction, Number(l.principal), st.interest, st.total,
        st.paid, st.remaining, l.currency, convert(st.remaining, l.currency, s.base, s.rates)?.toFixed(2) ?? "",
        l.startDate, st.next?.due ?? "", l.closed ? "closed" : st.done ? "settled" : st.overdue ? "overdue" : "open", l.note ?? "",
      ];
    }),
  ]));
}

export function billsCsv() {
  const today = todayFn();
  downloadText("kobo-bills.csv", toCsv([
    ["Bill", "Amount", "Currency", "How often", "Category", "Starts", "Ends", "Next due", "Paid so far", "Note"],
    ...all("bills").map(b => {
      const dues = duesBetween(b, b.start, today);
      return [
        b.name, Number(b.amount), b.currency, stepLabel(b.every), b.category, b.start, b.until ?? "",
        dues.filter(d => !isPaid(b, d))[0] ?? "", b.paid.length, b.note ?? "",
      ];
    }),
  ]));
}

/** The savings balances, as they stand today. */
export function placesCsv() {
  const s = settings();
  const entries = all("entries");
  downloadText("kobo-savings.csv", toCsv([
    ["Place", "Kind", "Balance", "Currency", `Balance in ${s.base}`, "Goal", "Goal date", "Archived", "Notes"],
    ...all("places").map(p => {
      const bal = placeBalance(entries, p.id);
      return [p.name, p.kind, bal, p.currency, convert(bal, p.currency, s.base, s.rates)?.toFixed(2) ?? "", p.goal ?? "", p.goalDate ?? "", p.archived ? "yes" : "", p.description ?? ""];
    }),
  ]));
}

/** A month's figures, the way you'd paste them into a message. */
export function monthText(month: string, lines: { label: string; value: string }[]): string {
  return [`${monthLabel(month)} — Kobo`, ...lines.map(l => `${l.label}: ${l.value}`)].join("\n");
}
