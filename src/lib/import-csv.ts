// Bank statements. Every Nigerian bank exports a slightly different CSV, so Kobo doesn't
// pretend to know them all: it reads the header, guesses which column is which, and lets you
// correct the guess once. The mapping is remembered per bank, so the next statement is a
// two-tap job.
//
// Two shapes cover every statement I've seen: one signed "amount" column, or separate
// "debit" and "credit" columns.

import { addTransaction } from "./actions";
import { all } from "./store";
import { ymd } from "./dates";
import type { Transaction } from "./model";

export interface CsvMapping {
  /** Column indexes, -1 for "not in this file". */
  date: number;
  amount: number;
  debit: number;
  credit: number;
  note: number;
  balance: number;
  /** With one amount column: whether a positive number means money in. */
  positiveIsIncome: boolean;
  /** Day order in this bank's dates, when it isn't obvious. */
  dayFirst: boolean;
}

export interface ParsedRow {
  day: string; amount: number; kind: Transaction["kind"]; note: string;
  /** An existing entry on the same day, same amount, similar note. */
  duplicateOf?: string;
  /** Rows that couldn't be read are kept, with why, rather than silently dropped. */
  problem?: string;
}

export class CsvError extends Error {}

/** Splits CSV text, honouring quotes, commas inside quotes, and both line endings. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const t = text.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c === '"') {
        if (t[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += c;
      continue;
    }
    if (c === '"') { quoted = true; continue; }
    if (c === ",") { row.push(cell); cell = ""; continue; }
    if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some(x => x.trim() !== "")) rows.push(row);
      row = [];
      continue;
    }
    cell += c;
  }
  row.push(cell);
  if (row.some(x => x.trim() !== "")) rows.push(row);
  if (!rows.length) throw new CsvError("That file is empty.");
  return rows;
}

const HEADERS: Record<keyof Omit<CsvMapping, "positiveIsIncome" | "dayFirst">, RegExp> = {
  date: /^(transaction\s*)?(date|value\s*date|posting\s*date|trans\.?\s*date|date\s*&?\s*time)$/i,
  amount: /^(amount|value|transaction\s*amount|naira\s*amount|ngn)$/i,
  debit: /^(debit|withdrawal|money\s*out|dr|debit\s*amount|outflow)$/i,
  credit: /^(credit|deposit|money\s*in|cr|credit\s*amount|inflow|lodgement)$/i,
  note: /^(narration|description|details|remarks|reference|particulars|transaction\s*details|memo)$/i,
  balance: /^(balance|running\s*balance|closing\s*balance|available\s*balance)$/i,
};

/** Guesses the mapping from the header row. Anything it can't find comes back as -1. */
export function guessMapping(header: string[]): CsvMapping {
  const find = (re: RegExp) => header.findIndex(h => re.test(h.trim()));
  const m: CsvMapping = {
    date: find(HEADERS.date), amount: find(HEADERS.amount), debit: find(HEADERS.debit),
    credit: find(HEADERS.credit), note: find(HEADERS.note), balance: find(HEADERS.balance),
    positiveIsIncome: true, dayFirst: true,
  };
  // Loose fallbacks, for headers that are only roughly named.
  if (m.date < 0) m.date = header.findIndex(h => /date/i.test(h));
  if (m.note < 0) m.note = header.findIndex(h => /narration|descript|detail|remark|refer/i.test(h));
  if (m.amount < 0 && m.debit < 0 && m.credit < 0) m.amount = header.findIndex(h => /amount/i.test(h));
  return m;
}

export const mappingLooksUsable = (m: CsvMapping) => m.date >= 0 && (m.amount >= 0 || m.debit >= 0 || m.credit >= 0);

/** Reads a statement's date: ISO, or d/m/y and m/d/y, or "12-Jan-2026". */
export function readDate(raw: string, dayFirst = true): string | null {
  const s = raw.trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (m) {
    const a = Number(m[1]), b = Number(m[2]);
    let [d, mo] = dayFirst ? [a, b] : [b, a];
    // A number over 12 can only be the day, whatever the bank's usual order.
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    if (!d || !mo || mo > 12 || d > 31) return null;
    return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  m = s.match(/^(\d{1,2})[-\s]([A-Za-z]{3,})[-\s](\d{2,4})/);
  if (m) {
    const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    const mo = months.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
    if (!mo) return null;
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return `${y}-${String(mo).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : ymd(d);
}

/** A statement number: "1,250.00", "(500)" and "-500" all read as you'd expect. */
export function readMoney(raw: string): number | null {
  const s = raw.trim();
  if (!s || /^-+$/.test(s)) return null;
  const negative = /^\(.*\)$/.test(s) || s.startsWith("-");
  const digits = s.replace(/[()\s,₦]/g, "").replace(/^[-+]/, "").replace(/[A-Za-z]/g, "");
  if (!digits || !/\d/.test(digits)) return null;
  const n = Number(digits);
  if (!Number.isFinite(n) || n === 0) return null;
  return negative ? -n : n;
}

/** Turns rows into entries, flagging anything that looks like it is already in Kobo. */
export function readRows(rows: string[][], map: CsvMapping, opts: { hasHeader?: boolean } = {}): ParsedRow[] {
  const body = opts.hasHeader === false ? rows : rows.slice(1);
  const existing = all("transactions");
  const out: ParsedRow[] = [];
  for (const r of body) {
    const cell = (i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
    const day = readDate(cell(map.date), map.dayFirst);
    const note = cell(map.note).replace(/\s+/g, " ").slice(0, 200);
    if (!day) { out.push({ day: "", amount: 0, kind: "expense", note, problem: "No date Kobo could read" }); continue; }

    let amount: number | null = null;
    let kind: Transaction["kind"] = "expense";
    if (map.debit >= 0 || map.credit >= 0) {
      const dr = map.debit >= 0 ? readMoney(cell(map.debit)) : null;
      const cr = map.credit >= 0 ? readMoney(cell(map.credit)) : null;
      if (dr) { amount = Math.abs(dr); kind = "expense"; }
      else if (cr) { amount = Math.abs(cr); kind = "income"; }
    } else {
      const v = readMoney(cell(map.amount));
      if (v !== null) {
        amount = Math.abs(v);
        const positive = v > 0;
        kind = positive === map.positiveIsIncome ? "income" : "expense";
      }
    }
    if (amount === null) { out.push({ day, amount: 0, kind, note, problem: "No amount in this row" }); continue; }

    const key = note.toLowerCase().slice(0, 24);
    const dup = existing.find(t => t.day === day && Math.abs(Number(t.amount) - amount!) < 0.005 && t.kind === kind
      && (!key || (t.note ?? "").toLowerCase().includes(key) || key.includes((t.note ?? "").toLowerCase().slice(0, 24))));
    out.push({ day, amount, kind, note, duplicateOf: dup?.id });
  }
  return out;
}

/** Saves the rows you ticked. Categories are left for you to set; "Other" is where they land. */
export function commitRows(rows: ParsedRow[], opts: { currency: string; method: string | null; category?: (r: ParsedRow) => string }): number {
  let n = 0;
  for (const r of rows) {
    if (r.problem || !r.amount) continue;
    addTransaction({
      kind: r.kind,
      amount: r.amount,
      currency: opts.currency,
      category: opts.category?.(r) || (r.kind === "expense" ? "Other" : "Other income"),
      method: r.kind === "expense" ? opts.method : null,
      note: r.note || null,
      day: r.day,
    });
    n++;
  }
  return n;
}

// ── Remembered per bank ────────────────────────────────────────────────────
const KEY = "kobo:csv-maps";
type Saved = Record<string, CsvMapping>;
const read = (): Saved => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Saved; } catch { return {}; } };

/** Statements from one bank share a header, so the header itself is the key. */
export const fingerprint = (header: string[]) => header.map(h => h.trim().toLowerCase()).join("|").slice(0, 300);
export const savedMapping = (header: string[]): CsvMapping | null => read()[fingerprint(header)] ?? null;
export function saveMapping(header: string[], m: CsvMapping) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...read(), [fingerprint(header)]: m })); } catch {}
}
