// Three small jobs for your own Gemini key, each optional: read a receipt photo, make sense
// of a sentence this app's own parser couldn't, and write up a month. Everything AI returns
// is shown to you as a draft to check — it fills the form, it never saves on its own.

import { categoryList } from "./actions";
import { type MonthSummary } from "./compute";
import { monthLabel, today as todayFn } from "./dates";
import { AiError, filePart, generate, readJson, type Part } from "./gemini";
import { money } from "./money";
import type { Transaction } from "./model";
import { settings } from "./store";

export interface Draft {
  kind: Transaction["kind"];
  amount: number | null;
  currency?: string;
  category: string | null;
  method: string | null;
  day: string | null;
  note: string | null;
}

const KEY = () => settings().geminiKey.trim();
export const aiReady = () => !!KEY();

const rules = (kind: "expense" | "income" | "both") => {
  const s = settings();
  const cats = kind === "both"
    ? [...categoryList("expense"), ...categoryList("income")]
    : categoryList(kind);
  return [
    `Today is ${todayFn()}. The person's main currency is ${s.base}.`,
    `Use only these categories, copied exactly: ${cats.join("; ")}.`,
    `Amounts are Nigerian: "5k" means 5000, "2.5m" means 2500000. Never invent an amount you cannot see.`,
    `Payment methods, if you can tell: transfer, cash, pos, card, ussd, wallet.`,
    `Reply as JSON only: {"kind":"expense"|"income","amount":number|null,"currency":"NGN","category":string|null,"method":string|null,"day":"YYYY-MM-DD"|null,"note":string|null}.`,
    `Set a field to null rather than guessing it.`,
  ].join("\n");
};

/** Reads a photo of a receipt or a bank alert into a draft entry. */
export async function readReceipt(image: Blob): Promise<Draft> {
  const key = KEY();
  if (!key) throw new AiError("key");
  const parts: Part[] = [
    { text: "This is a photograph of a receipt, invoice or bank alert. Pull out the total actually paid (not the subtotal, not the change given), the date, the merchant and what it was for." },
    await filePart(image),
  ];
  const text = await generate({ key, model: settings().geminiModel, parts, system: rules("expense"), json: true, maxTokens: 600 });
  return clean(readJson<Partial<Draft>>(text), "expense");
}

/** For a sentence the built-in parser couldn't place: "sent 20k to mum's hospital bill last tuesday". */
export async function understand(line: string): Promise<Draft> {
  const key = KEY();
  if (!key) throw new AiError("key");
  const text = await generate({
    key, model: settings().geminiModel,
    parts: [{ text: `Turn this into one money entry: ${JSON.stringify(line)}` }],
    system: rules("both"), json: true, maxTokens: 400,
  });
  return clean(readJson<Partial<Draft>>(text), "expense");
}

/** Several pasted lines at once. One entry per line, in the same order. */
export async function understandMany(lines: string[]): Promise<Draft[]> {
  const key = KEY();
  if (!key) throw new AiError("key");
  const text = await generate({
    key, model: settings().geminiModel,
    parts: [{ text: `Turn each line into one money entry, in the same order:\n${lines.map((l, i) => `${i + 1}. ${l}`).join("\n")}` }],
    system: `${rules("both")}\nReply with a JSON array of those objects, one per line given.`,
    json: true, maxTokens: 1600,
  });
  const rows = readJson<Partial<Draft>[]>(text);
  return (Array.isArray(rows) ? rows : []).map(r => clean(r, "expense"));
}

/** A few sentences about the month, from the figures only — no advice it can't support. */
export async function monthWriteup(s: MonthSummary, prev: MonthSummary): Promise<string> {
  const key = KEY();
  if (!key) throw new AiError("key");
  const base = settings().base;
  const fmt = (v: number) => money(v, base);
  const top = [...s.byCategory].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const facts = [
    `Month: ${monthLabel(s.month)}`,
    `Money in: ${fmt(s.income)}${s.borrowed ? ` (of which ${fmt(s.borrowed)} is borrowed)` : ""}`,
    `Money out: ${fmt(s.expense)} (last month ${fmt(prev.expense)})`,
    `Put into savings: ${fmt(s.saved)}`,
    `Entries: ${s.tx.length}`,
    `Spending by category: ${top.map(([c, v]) => `${c} ${fmt(v)}`).join(", ") || "none"}`,
  ].join("\n");
  return generate({
    key, model: settings().geminiModel,
    parts: [{ text: facts }],
    system: [
      "You are looking at one person's own money figures for a month, in Nigeria.",
      "Write 3 to 5 short sentences in plain English: what stands out, what changed from last month, and one thing worth watching.",
      "Use only the figures given. Never invent a number, a category or an event.",
      "No greeting, no sign-off, no markdown, no bullet points. Be calm and specific, not cheerful.",
    ].join(" "),
    maxTokens: 500,
  });
}

const METHODS = new Set(["transfer", "cash", "pos", "card", "ussd", "wallet"]);

/** Keeps the model honest: real categories, sane amounts, a date Kobo can store. */
function clean(d: Partial<Draft>, fallbackKind: Transaction["kind"]): Draft {
  const kind: Transaction["kind"] = d.kind === "income" ? "income" : d.kind === "expense" ? "expense" : fallbackKind;
  const known = new Set(categoryList(kind));
  const amount = Number(d.amount);
  const day = typeof d.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.day) ? d.day : null;
  return {
    kind,
    amount: Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : null,
    currency: typeof d.currency === "string" && /^[A-Z]{3}$/.test(d.currency) ? d.currency : undefined,
    category: typeof d.category === "string" && known.has(d.category) ? d.category : null,
    method: typeof d.method === "string" && METHODS.has(d.method) ? d.method : null,
    day,
    note: typeof d.note === "string" && d.note.trim() ? d.note.trim().slice(0, 200) : null,
  };
}
