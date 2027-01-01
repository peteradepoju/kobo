// Every change to the data goes through here, so the rules live in one place: paying a loan
// also records the expense, deleting a payment takes its expense with it, and a category you
// hide keeps the entries that already use it.

import { all, get, put, remove, settings, setSettings } from "./store";
import { today as todayFn } from "./dates";
import { dueAt, isPaid } from "./bill-math";
import { loanState } from "./loan-math";
import { paidOn } from "./compute";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, KEEP_CATEGORIES } from "./money";
import { type Bill, type Entry, type Loan, type LoanPayment, type Place, type Rule, type Transaction, newId } from "./model";
import type { Split } from "./split";

// ── Transactions ───────────────────────────────────────────────────────────

export type NewTx = Partial<Transaction> & Pick<Transaction, "kind" | "amount">;

export function addTransaction(t: NewTx): Transaction {
  const s = settings();
  const row: Transaction = {
    id: t.id ?? newId(),
    kind: t.kind,
    amount: t.amount,
    currency: t.currency ?? s.base,
    category: t.category || (t.kind === "expense" ? "Other" : "Other income"),
    method: t.kind === "expense" ? (t.method ?? "transfer") : null,
    note: t.note?.trim() || null,
    day: t.day ?? todayFn(),
    time: t.time ?? null,
    loanId: t.loanId ?? null,
    billId: t.billId ?? null,
    files: t.files ?? [],
  };
  const { id, ...rest } = row;
  put("transactions", id, rest);
  return row;
}

export function editTransaction(id: string, patch: Partial<Transaction>) {
  // Income has no payment method, so switching kind clears it rather than leaving a stale one.
  if (patch.kind === "income") patch = { ...patch, method: null };
  put("transactions", id, patch);
}

/** Removes a transaction, and unhooks it from the loan payment or bill that made it. */
export function deleteTransaction(id: string) {
  for (const p of all("payments")) if (p.txId === id) put("payments", p.id, { txId: null });
  for (const b of all("bills")) {
    if (b.paid.some(p => p.txId === id)) put("bills", b.id, { paid: b.paid.map(p => (p.txId === id ? { ...p, txId: null } : p)) });
  }
  remove("transactions", id);
}

// ── Savings ────────────────────────────────────────────────────────────────

export function addPlace(p: Partial<Place> & Pick<Place, "name">): Place {
  const row: Place = {
    id: p.id ?? newId(), name: p.name.trim(), kind: p.kind ?? "app", currency: p.currency ?? settings().base,
    description: p.description?.trim() || null, goal: p.goal ?? null, goalDate: p.goalDate ?? null, archived: false,
  };
  const { id, ...rest } = row;
  put("places", id, rest);
  return row;
}
export function addEntry(e: Partial<Entry> & Pick<Entry, "placeId" | "kind" | "amount">): Entry {
  const row: Entry = {
    id: e.id ?? newId(), placeId: e.placeId, kind: e.kind, amount: e.amount,
    note: e.note?.trim() || null, day: e.day ?? todayFn(), time: e.time ?? null,
  };
  const { id, ...rest } = row;
  put("entries", id, rest);
  return row;
}
/** Deleting a savings place takes its deposits and withdrawals with it. */
export function deletePlace(id: string) {
  for (const e of all("entries")) if (e.placeId === id) remove("entries", e.id);
  remove("places", id);
}

// ── Loans and money owed ───────────────────────────────────────────────────

export function addLoan(l: Partial<Loan> & Pick<Loan, "direction" | "counterparty" | "principal">): Loan {
  const s = settings();
  const row: Loan = {
    id: l.id ?? newId(),
    kind: l.kind ?? "loan",
    direction: l.direction,
    counterparty: l.counterparty.trim(),
    principal: l.principal,
    currency: l.currency ?? s.base,
    interestType: l.interestType ?? "none",
    interestValue: l.interestValue ?? 0,
    startDate: l.startDate ?? todayFn(),
    frequency: l.frequency ?? (l.kind === "owe" ? "once" : "monthly"),
    installments: l.frequency === "once" || l.kind === "owe" ? 1 : (l.installments ?? 3),
    firstDue: l.firstDue ?? null,
    category: l.category ?? null,
    note: l.note?.trim() || null,
    remind: l.remind ?? true,
    closed: false,
  };
  const { id, ...rest } = row;
  put("loans", id, rest);
  return row;
}

/**
 * Records a payment against a loan or something owed, and (unless you say otherwise) the
 * matching budget entry: money out when you're paying, money in when you're being paid.
 */
export function payLoan(loan: Loan, amount: number, opts: { day?: string; note?: string; toBudget?: boolean } = {}): LoanPayment {
  const day = opts.day ?? todayFn();
  const borrowed = loan.direction === "borrowed";
  let txId: string | null = null;
  if (opts.toBudget !== false) {
    const category = loan.kind === "owe"
      ? loan.category || (borrowed ? "Other" : "Other income")
      : borrowed ? "Loan repayment" : "Loan repaid to me";
    const what = loan.kind === "owe" && loan.note ? ` (${loan.note})` : "";
    txId = addTransaction({
      kind: borrowed ? "expense" : "income", amount, currency: loan.currency, category,
      method: borrowed ? "transfer" : null,
      note: `${loan.counterparty}${what}${opts.note ? ` · ${opts.note}` : ""}`,
      day, loanId: loan.id,
    }).id;
  }
  const row: LoanPayment = { id: newId(), loanId: loan.id, amount, day, note: opts.note?.trim() || null, txId };
  const { id, ...rest } = row;
  put("payments", id, rest);
  return row;
}

/** Removes a payment and the budget entry it created. */
export function deletePayment(p: LoanPayment) {
  if (p.txId) remove("transactions", p.txId);
  remove("payments", p.id);
}

/** Deleting a loan takes its payment history; the budget entries it made stay. */
export function deleteLoan(id: string) {
  for (const p of all("payments")) if (p.loanId === id) remove("payments", p.id);
  for (const t of all("transactions")) if (t.loanId === id) put("transactions", t.id, { loanId: null });
  remove("loans", id);
}

export const loanLeft = (loan: Loan, today = todayFn()) => loanState(loan, paidOn(all("payments"), loan.id), today);

// ── Bills ──────────────────────────────────────────────────────────────────

export function addBill(b: Partial<Bill> & Pick<Bill, "name" | "amount">): Bill {
  const s = settings();
  const row: Bill = {
    id: b.id ?? newId(), name: b.name.trim(), amount: b.amount, currency: b.currency ?? s.base,
    category: b.category || "Other", method: b.method ?? "transfer", every: b.every ?? "month",
    start: b.start ?? todayFn(), until: b.until ?? null, paid: b.paid ?? [],
    remind: b.remind ?? true, remindDays: b.remindDays ?? 2, note: b.note?.trim() || null, archived: false,
  };
  const { id, ...rest } = row;
  put("bills", id, rest);
  return row;
}

/** Marks one due date paid and records the expense. Paying twice is a no-op. */
export function payBill(bill: Bill, due: string, opts: { amount?: number; day?: string; toBudget?: boolean } = {}): Transaction | null {
  if (isPaid(bill, due)) return null;
  const amount = opts.amount ?? (Number(bill.amount) || 0);
  let tx: Transaction | null = null;
  if (opts.toBudget !== false && amount > 0) {
    tx = addTransaction({
      kind: "expense", amount, currency: bill.currency, category: bill.category, method: bill.method,
      note: bill.name, day: opts.day ?? due, billId: bill.id,
    });
  }
  put("bills", bill.id, { paid: [{ due, txId: tx?.id ?? null }, ...bill.paid] });
  return tx;
}

/** Undoes "paid", and removes the expense it recorded. */
export function unpayBill(bill: Bill, due: string) {
  const hit = bill.paid.find(p => p.due === due);
  if (hit?.txId) remove("transactions", hit.txId);
  put("bills", bill.id, { paid: bill.paid.filter(p => p.due !== due) });
}

export function deleteBill(id: string) {
  for (const t of all("transactions")) if (t.billId === id) put("transactions", t.id, { billId: null });
  remove("bills", id);
}

/** The next due date of a bill, ignoring what's been paid — used when editing. */
export const firstDueOf = (b: Pick<Bill, "every" | "start">) => dueAt(b, 0);

// ── Budgets ────────────────────────────────────────────────────────────────

/** Sets or clears a category's monthly limit. Null (or 0) removes it. */
export function setBudget(category: string, amount: number | null) {
  const existing = all("budgets").find(b => b.category === category);
  if (!amount) { if (existing) remove("budgets", existing.id); return; }
  if (existing) put("budgets", existing.id, { amount });
  else put("budgets", newId(), { category, amount });
}

/** The most this category may be, as a share of income. Null takes the ceiling off. */
export function setCeiling(category: string, ceiling: number | null) {
  const existing = all("budgets").find(b => b.category === category);
  if (existing) put("budgets", existing.id, { ceiling });
  // A ceiling with no amount behind it is still a decision worth keeping.
  else if (ceiling != null) put("budgets", newId(), { category, amount: 0, ceiling });
}

// ── Rules: the shares of income promised before anything else ──────────────

export function addRule(r: Partial<Rule> & Pick<Rule, "name" | "percent">): Rule {
  const row: Rule = {
    id: r.id ?? newId(),
    name: r.name.trim(),
    percent: Math.max(0, Math.min(1, r.percent)),
    kind: r.kind ?? "spend",
    category: r.category ?? null,
    note: r.note?.trim() || null,
  };
  const { id, ...rest } = row;
  put("rules", id, rest);
  return row;
}
export function editRule(id: string, patch: Partial<Rule>) {
  if (patch.percent != null) patch = { ...patch, percent: Math.max(0, Math.min(1, patch.percent)) };
  put("rules", id, patch);
}
export const deleteRule = (id: string) => remove("rules", id);

/**
 * Record an unplanned sum and every share it owes, in one go: the money coming in, each share
 * going out, and what is set aside. Done as separate entries rather than one net figure, so the
 * tithe shows up under giving and the saved part shows up in the fund — the same as if each had
 * been entered by hand, because later on nothing should look like a special case.
 */
export function recordExtra(split: Split, opts: { placeId?: string | null; day?: string; note?: string | null } = {}) {
  const day = opts.day ?? todayFn();
  const label = opts.note?.trim() || null;
  const from = label ? `From ${label}` : "From extra income";

  const income = addTransaction({
    kind: "income",
    amount: split.amount,
    category: split.kind === "gift" ? "Gifts" : split.kind === "refund" ? "Refunds" : "Side hustle / freelance",
    note: label,
    day,
  });

  const made: string[] = [income.id];
  for (const line of split.lines) {
    if (line.kind === "savings") {
      if (!opts.placeId) continue;   // nowhere to put it: left for the caller to report
      addEntry({ placeId: opts.placeId, kind: "deposit", amount: line.amount, note: `${line.name} · ${from}`, day });
    } else {
      made.push(addTransaction({
        kind: "expense", amount: line.amount, category: line.category || "Other",
        note: `${line.name} · ${from}`, day,
      }).id);
    }
  }
  if (split.tax > 0 && opts.placeId) {
    addEntry({ placeId: opts.placeId, kind: "deposit", amount: split.tax, note: `Tax set aside · ${from}`, day });
  }
  return { income, made };
}

// ── Categories ─────────────────────────────────────────────────────────────

/** The categories shown in pickers: built-in ones you haven't hidden, then your own. */
export function categoryList(kind: "expense" | "income"): string[] {
  const s = settings();
  const hidden = new Set(s.hiddenCategories);
  const builtIn = builtInNames(kind).filter(c => !hidden.has(c));
  return [...builtIn, ...(kind === "expense" ? s.ownExpense : s.ownIncome)];
}
/** Built-in category names, with any you've renamed shown under their new name. */
export const builtInNames = (kind: "expense" | "income") => {
  const renames = settings().categoryRenames;
  return (kind === "expense" ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map(c => renames[c.name] ?? c.name);
};

export function addCategory(kind: "expense" | "income", name: string, emoji?: string) {
  const s = settings();
  const clean = name.trim();
  if (!clean) return;
  // Adding back a built-in name you had hidden simply unhides it.
  if (builtInNames(kind).some(c => c.toLowerCase() === clean.toLowerCase())) {
    setSettings({ hiddenCategories: s.hiddenCategories.filter(h => h.toLowerCase() !== clean.toLowerCase()) });
    return;
  }
  const key = kind === "expense" ? "ownExpense" : "ownIncome";
  if (s[key].some(c => c.toLowerCase() === clean.toLowerCase())) return;
  setSettings({ [key]: [...s[key], clean], ...(emoji ? { categoryEmoji: { ...s.categoryEmoji, [clean]: emoji } } : {}) });
}

/** Built-in: hidden from pickers. Your own: removed. Past entries keep their category either way. */
export function removeCategory(kind: "expense" | "income", name: string) {
  const s = settings();
  if (KEEP_CATEGORIES.includes(name)) return;
  const key = kind === "expense" ? "ownExpense" : "ownIncome";
  if (s[key].includes(name)) {
    const emoji = { ...s.categoryEmoji };
    delete emoji[name];
    setSettings({ [key]: s[key].filter(c => c !== name), categoryEmoji: emoji });
  } else if (!s.hiddenCategories.includes(name)) {
    setSettings({ hiddenCategories: [...s.hiddenCategories, name] });
  }
}
export function restoreCategory(name: string) {
  setSettings({ hiddenCategories: settings().hiddenCategories.filter(h => h !== name) });
}
export function setCategoryEmoji(name: string, emoji: string) {
  setSettings({ categoryEmoji: { ...settings().categoryEmoji, [name]: emoji } });
}

/** Rename a category, built-in or your own. Entries that already use it move to the new name. */
export function renameCategory(kind: "expense" | "income", from: string, to: string) {
  const s = settings();
  const clean = to.trim();
  if (!clean || clean === from) return;
  if (KEEP_CATEGORIES.includes(from)) return;            // "Other" stays put: it's the fallback.
  // Don't clash with a category that already exists (same name, any case).
  if (categoryList(kind).some(c => c !== from && c.toLowerCase() === clean.toLowerCase())) return;

  // Carry any icon you chose across to the new name.
  let emoji = s.categoryEmoji;
  if (s.categoryEmoji[from]) { emoji = { ...s.categoryEmoji }; emoji[clean] = emoji[from]; delete emoji[from]; }

  const origin = (kind === "expense" ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map(c => c.name).find(o => (s.categoryRenames[o] ?? o) === from);
  if (origin) {
    // A built-in: remember the new name (or drop the note if it's back to default).
    const renames = { ...s.categoryRenames };
    if (clean === origin) delete renames[origin]; else renames[origin] = clean;
    setSettings({ categoryRenames: renames, categoryEmoji: emoji });
  } else {
    // One of your own: swap the name in your list.
    const key = kind === "expense" ? "ownExpense" : "ownIncome";
    setSettings({ [key]: s[key].map(c => (c === from ? clean : c)), categoryEmoji: emoji });
  }

  // Move every existing entry onto the new name.
  for (const t of all("transactions")) if (t.category === from) put("transactions", t.id, { category: clean });
  for (const b of all("budgets")) if (b.category === from) put("budgets", b.id, { category: clean });
  for (const b of all("bills")) if (b.category === from) put("bills", b.id, { category: clean });
  for (const l of all("loans")) if (l.category === from) put("loans", l.id, { category: clean });
}

/** Categories you use most, first — so the picker's top row is usually the right one. */
export function categoriesByUse(kind: "expense" | "income"): string[] {
  const count = new Map<string, number>();
  for (const t of all("transactions")) if (t.kind === kind) count.set(t.category, (count.get(t.category) ?? 0) + 1);
  const list = categoryList(kind);
  return [...list].sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0) || list.indexOf(a) - list.indexOf(b));
}

/** A few recent entries worth repeating in one tap, newest first and no duplicates. */
export function recentLike(kind: "expense" | "income", limit = 6): Transaction[] {
  const seen = new Set<string>();
  const out: Transaction[] = [];
  for (const t of [...all("transactions")].sort((a, b) => `${b.day}${b.time ?? ""}`.localeCompare(`${a.day}${a.time ?? ""}`))) {
    if (t.kind !== kind) continue;
    const k = `${t.category}|${t.note ?? ""}|${t.amount}`;
    if (seen.has(k)) continue;
    seen.add(k); out.push(t);
    if (out.length >= limit) break;
  }
  return out;
}

export const txById = (id: string) => get("transactions", id);
