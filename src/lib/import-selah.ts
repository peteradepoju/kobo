// Bringing your money across from Selah.
//
// Selah kept the budget on a server and stored each entry's moment in UTC, showing it in
// Lagos time. Kobo stores plain local days, so each moment is read back in Africa/Lagos —
// the time zone it was recorded in — and the day and time you actually saw are what land here.
//
// Selah's own row ids are reused as Kobo's, which makes importing the same file twice harmless:
// the second run merges onto the same records instead of making a second copy of your history.

import { put, settings, setSettings } from "./store";
import { CURRENCIES } from "./money";
import { convert } from "./money";
import type { Bill, Budget, Entry, Loan, LoanPayment, Place, Transaction } from "./model";

export const SELAH_FORMAT = "kobo.money-backup/1";

type Row = Record<string, unknown>;
export interface SelahBackup {
  format?: string; app?: string; exported_at?: string;
  settings?: { base?: string; rates?: { rates?: Record<string, number>; manual?: Record<string, boolean>; updated?: string | null } | null;
    categories?: { expense?: string[]; income?: string[]; hidden?: string[]; emoji?: Record<string, string>; renames?: Record<string, string> } | null;
    opening?: { amount?: number; currency?: string } | null };
  transactions?: Row[]; budgets?: Row[]; savings_places?: Row[]; savings_entries?: Row[]; loans?: Row[]; loan_payments?: Row[];
}

export class ImportError extends Error {}

const str = (v: unknown) => (typeof v === "string" ? v : v == null ? null : String(v));
const num = (v: unknown) => (Number(v) || 0);

const partsCache = new Map<string, Intl.DateTimeFormat>();
function lagos(): Intl.DateTimeFormat {
  let f = partsCache.get("lagos");
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
    partsCache.set("lagos", f);
  }
  return f;
}
/** A UTC moment from Selah → the local day and time it was recorded as, in Lagos. */
export function lagosDayTime(iso: unknown): { day: string; time: string | null } {
  const d = new Date(String(iso ?? ""));
  if (isNaN(d.getTime())) return { day: new Date().toISOString().slice(0, 10), time: null };
  const p: Record<string, string> = {};
  for (const part of lagos().formatToParts(d)) if (part.type !== "literal") p[part.type] = part.value;
  const hour = p.hour === "24" ? "00" : p.hour;
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${hour}:${p.minute}` };
}

const INTEREST: Record<string, Loan["interestType"]> = {
  none: "none", monthly_percent: "monthlyPercent", total_percent: "totalPercent", amount: "amount",
};

export interface ImportCounts { transactions: number; budgets: number; places: number; entries: number; loans: number; payments: number; bills: number; settings: boolean }

export function readBackup(text: string): SelahBackup {
  let body: unknown;
  try { body = JSON.parse(text); } catch { throw new ImportError("That file isn't JSON. Pick the file Selah saved under Budget → Settings → Money backup."); }
  const b = body as SelahBackup;
  if (!b || typeof b !== "object") throw new ImportError("That file doesn't look like a Kobo or Selah backup.");
  if (b.format && b.format !== SELAH_FORMAT && !b.format.startsWith("kobo.")) {
    throw new ImportError(`This file says it is “${b.format}”, which Kobo doesn't know how to read.`);
  }
  if (!b.transactions && !b.loans && !b.savings_places && !b.budgets) {
    throw new ImportError("There's nothing to import in that file: no entries, budgets, savings or loans.");
  }
  return b;
}

/** Writes a Selah backup into Kobo. Safe to run twice: ids carry over, so rows merge. */
export function importBackup(b: SelahBackup): ImportCounts {
  const counts: ImportCounts = { transactions: 0, budgets: 0, places: 0, entries: 0, loans: 0, payments: 0, bills: 0, settings: false };

  for (const r of b.transactions ?? []) {
    const id = str(r.id); if (!id) continue;
    const { day, time } = lagosDayTime(r.occurred_at);
    const row: Omit<Transaction, "id"> = {
      kind: r.kind === "income" ? "income" : "expense",
      amount: num(r.amount),
      currency: str(r.currency) ?? "NGN",
      category: str(r.category) ?? (r.kind === "income" ? "Other income" : "Other"),
      method: r.kind === "income" ? null : str(r.method),
      note: str(r.note),
      day,
      // Selah stored "the day only" entries at midday with a flag; keep that as "no time".
      time: r.time_known === false ? null : time,
      loanId: str(r.loan_id),
      billId: null,
      files: [],
    };
    put("transactions", id, row);
    counts.transactions++;
  }

  for (const r of b.budgets ?? []) {
    const id = str(r.id); if (!id) continue;
    const row: Omit<Budget, "id"> = { category: str(r.category) ?? "Other", amount: num(r.amount) };
    put("budgets", id, row);
    counts.budgets++;
  }

  for (const r of b.savings_places ?? []) {
    const id = str(r.id); if (!id) continue;
    const row: Omit<Place, "id"> = {
      name: str(r.name) ?? "Savings",
      kind: str(r.kind) ?? "other",
      currency: str(r.currency) ?? "NGN",
      description: str(r.description),
      goal: r.goal == null ? null : num(r.goal),
      goalDate: str(r.goal_date),
      archived: !!r.archived_at,
    };
    put("places", id, row);
    counts.places++;
  }

  for (const r of b.savings_entries ?? []) {
    const id = str(r.id); if (!id) continue;
    const { day, time } = lagosDayTime(r.occurred_at);
    const kind = r.kind === "withdrawal" ? "withdrawal" : r.kind === "interest" ? "interest" : "deposit";
    const row: Omit<Entry, "id"> = { placeId: str(r.place_id) ?? "", kind, amount: num(r.amount), note: str(r.note), day, time };
    if (!row.placeId) continue;
    put("entries", id, row);
    counts.entries++;
  }

  for (const r of b.loans ?? []) {
    const id = str(r.id); if (!id) continue;
    const kind = r.kind === "owe" ? "owe" : "loan";
    const row: Omit<Loan, "id"> = {
      kind,
      direction: r.direction === "lent" ? "lent" : "borrowed",
      counterparty: str(r.counterparty) ?? "Someone",
      principal: num(r.principal),
      currency: str(r.currency) ?? "NGN",
      interestType: INTEREST[String(r.interest_type ?? "none")] ?? "none",
      interestValue: num(r.interest_value),
      startDate: (str(r.start_date) ?? new Date().toISOString().slice(0, 10)).slice(0, 10),
      frequency: r.frequency === "weekly" ? "weekly" : r.frequency === "once" ? "once" : "monthly",
      installments: Math.max(1, Math.round(num(r.installments)) || 1),
      firstDue: str(r.first_due)?.slice(0, 10) ?? null,
      category: str(r.category),
      note: str(r.note),
      remind: !!r.remind,
      closed: !!r.closed_at,
    };
    put("loans", id, row);
    counts.loans++;
  }

  for (const r of b.loan_payments ?? []) {
    const id = str(r.id); if (!id) continue;
    const row: Omit<LoanPayment, "id"> = {
      loanId: str(r.loan_id) ?? "",
      amount: num(r.amount),
      day: (str(r.paid_on) ?? new Date().toISOString().slice(0, 10)).slice(0, 10),
      note: str(r.note),
      txId: str(r.transaction_id),
    };
    if (!row.loanId) continue;
    put("payments", id, row);
    counts.payments++;
  }

  // Kobo's own backups carry bills; Selah's never will.
  for (const r of ((b as unknown as { bills?: Row[] }).bills ?? [])) {
    const id = str(r.id); if (!id) continue;
    put("bills", id, r as unknown as Omit<Bill, "id">);
    counts.bills++;
  }

  const s = b.settings;
  if (s) {
    const cur = settings();
    const base = s.base && CURRENCIES.some(c => c.code === s.base) ? s.base : cur.base;
    const rates = { ...cur.rates, ...(s.rates?.rates ?? {}) };
    const manualRates = { ...cur.manualRates, ...(s.rates?.manual ?? {}) };
    // Selah's starting balance had its own currency; Kobo keeps one, in your main currency.
    const openAmount = num(s.opening?.amount);
    const openCurrency = s.opening?.currency ?? base;
    const opening = openAmount ? (convert(openAmount, openCurrency, base, rates) ?? cur.opening) : cur.opening;
    setSettings({
      base,
      rates,
      manualRates,
      ratesUpdated: s.rates?.updated ?? cur.ratesUpdated,
      opening,
      ownExpense: [...new Set([...cur.ownExpense, ...(s.categories?.expense ?? [])])],
      ownIncome: [...new Set([...cur.ownIncome, ...(s.categories?.income ?? [])])],
      hiddenCategories: [...new Set([...cur.hiddenCategories, ...(s.categories?.hidden ?? [])])],
      categoryEmoji: { ...cur.categoryEmoji, ...(s.categories?.emoji ?? {}) },
      categoryRenames: { ...cur.categoryRenames, ...(s.categories?.renames ?? {}) },
    });
    counts.settings = true;
  }
  return counts;
}

/** What the file holds, before anything is written — so the import screen can show a preview. */
export function describeBackup(b: SelahBackup) {
  const n = (x?: Row[]) => x?.length ?? 0;
  const tx = b.transactions ?? [];
  const days = tx.map(t => lagosDayTime(t.occurred_at).day).sort();
  return {
    transactions: n(tx), budgets: n(b.budgets), places: n(b.savings_places), entries: n(b.savings_entries),
    loans: n(b.loans), payments: n(b.loan_payments),
    from: days[0] ?? null, to: days[days.length - 1] ?? null,
    exportedAt: b.exported_at ?? null,
    base: b.settings?.base ?? null,
  };
}
