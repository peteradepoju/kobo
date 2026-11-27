// Typing an entry the way you'd say it: "fuel 15k yesterday", "5k transport cash",
// "salary 450k in". No AI needed — AI only steps in for the sentences this can't crack
// (ai.ts), and only if you've added your own key.

import { addDays, today as todayFn } from "./dates";
import { categoryList } from "./actions";
import { categoryMeta, METHODS, parseAmount } from "./money";
import type { Transaction } from "./model";

export interface Parsed {
  amount: number | null;
  kind: Transaction["kind"];
  category: string | null;
  method: string | null;
  day: string;
  note: string;
  /** What the parser actually recognised, so the sheet can show it back to you. */
  matched: { amount?: string; day?: string; category?: string; method?: string };
}

const INCOME_WORDS = /\b(salary|income|earned|received|got paid|paid me|credit(ed)?|refund|dividend|allowance|in)\b/i;
const METHOD_WORDS: Record<string, RegExp> = {
  cash: /\bcash\b/i,
  transfer: /\b(transfer|transferred|bank)\b/i,
  pos: /\bpos\b/i,
  card: /\bcard\b/i,
  ussd: /\bussd\b/i,
  wallet: /\b(opay|palmpay|moniepoint|kuda|wallet|momo)\b/i,
};

/** Words that point at a category, beyond the category names themselves. */
const HINTS: Record<string, RegExp> = {
  "Fuel (car)": /\b(fuel|petrol|pms|diesel for car)\b/i,
  Transport: /\b(transport|bus|keke|okada|bolt|uber|taxi|fare|danfo)\b/i,
  "Data & airtime": /\b(data|airtime|recharge|mtn|glo|airtel|9mobile)\b/i,
  Electricity: /\b(nepa|light|electricity|band a|prepaid meter|units)\b/i,
  "Generator & diesel": /\b(generator|gen|diesel|agò)\b/i,
  "Food & groceries": /\b(food|market|groceries|provisions|foodstuff|rice|beans)\b/i,
  "Eating out": /\b(eat(ing)? out|restaurant|buka|shawarma|suya|canteen|lunch|breakfast|dinner)\b/i,
  "Rent & housing": /\b(rent|landlord|service charge)\b/i,
  "Tithe & offerings": /\b(tithe|offering|seed|church)\b/i,
  "Health & pharmacy": /\b(drugs?|pharmacy|hospital|clinic|medical|test)\b/i,
  "School fees & education": /\b(school fees|tuition|books?|lesson|exam)\b/i,
  "Cable TV & subscriptions": /\b(dstv|gotv|netflix|spotify|subscription|showmax)\b/i,
  "Bank charges & levies": /\b(charges?|levy|stamp duty|sms alert|maintenance fee)\b/i,
  "Clothing & personal care": /\b(clothes|shirt|shoes|barber|salon|hair|cream)\b/i,
  "Giving & family support": /\b(gave|sent to|support|black tax|mum|mother|dad|father|brother|sister)\b/i,
  Salary: /\bsalary\b/i,
  Gifts: /\b(gift|dash(ed)?)\b/i,
  "Business income": /\b(sales|sold|business income|profit)\b/i,
};

/** Reads one line into the fields of an entry. Nothing it can't place is left as the note. */
export function parseLine(text: string, now = todayFn()): Parsed {
  let rest = ` ${text} `;
  const matched: Parsed["matched"] = {};

  // Amount: "15k", "₦2,500", "1.5m", "450".
  const amountRe = /(?:^|\s)(₦\s?)?(\d[\d,]*(?:\.\d+)?\s?[kmb]?)(?=\s|$)/i;
  let amount: number | null = null;
  const am = rest.match(amountRe);
  if (am) {
    const parsed = parseAmount(am[2].replace(/\s/g, ""));
    if (parsed) {
      amount = parsed;
      matched.amount = am[0].trim();
      rest = rest.replace(am[0], " ");
    }
  }

  // When.
  let day = now;
  const when: [RegExp, string][] = [
    [/\byesterday\b/i, addDays(now, -1)],
    [/\btoday\b/i, now],
    [/\btomorrow\b/i, addDays(now, 1)],
    [/\blast night\b/i, addDays(now, -1)],
  ];
  for (const [re, value] of when) {
    const m = rest.match(re);
    if (m) { day = value; matched.day = m[0]; rest = rest.replace(m[0], " "); break; }
  }
  if (!matched.day) {
    // "on 12/03", "3 days ago", "12-03-2026"
    const ago = rest.match(/\b(\d{1,2})\s*days?\s*ago\b/i);
    if (ago) { day = addDays(now, -Number(ago[1])); matched.day = ago[0]; rest = rest.replace(ago[0], " "); }
    else {
      const iso = rest.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
      if (iso) { day = iso[0]; matched.day = iso[0]; rest = rest.replace(iso[0], " "); }
      else {
        const dm = rest.match(/\b(\d{1,2})[/](\d{1,2})(?:[/](\d{2,4}))?\b/);
        if (dm) {
          const y = dm[3] ? (dm[3].length === 2 ? 2000 + Number(dm[3]) : Number(dm[3])) : Number(now.slice(0, 4));
          const mo = Number(dm[2]), d = Number(dm[1]);
          if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
            day = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
            matched.day = dm[0];
            rest = rest.replace(dm[0], " ");
          }
        }
      }
    }
  }

  // Money in or out. "in"/"out" on their own win over the softer words.
  let kind: Transaction["kind"] = "expense";
  const outWord = rest.match(/(?:^|\s)(spent|paid|bought|out)(?=\s|$)/i);
  const inWord = rest.match(/(?:^|\s)(income|salary|received|got|in)(?=\s|$)/i);
  if (inWord && !outWord) kind = "income";
  else if (INCOME_WORDS.test(rest) && !outWord) kind = "income";

  // How it was paid.
  let method: string | null = null;
  for (const [key, re] of Object.entries(METHOD_WORDS)) {
    const m = rest.match(re);
    if (m) { method = key; matched.method = m[0]; rest = rest.replace(m[0], " "); break; }
  }

  // Category: your own list first (so a category you made wins), then the hint words.
  let category: string | null = null;
  const list = categoryList(kind);
  for (const c of [...list].sort((a, b) => b.length - a.length)) {
    const re = new RegExp(`\\b${c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").split(/\s*[&/]\s*/)[0]}\\b`, "i");
    const m = rest.match(re);
    if (m && m[0].length >= 4) { category = c; matched.category = m[0]; break; }
  }
  if (!category) {
    for (const [c, re] of Object.entries(HINTS)) {
      if (!list.includes(c)) continue;
      const m = rest.match(re);
      if (m) { category = c; matched.category = m[0]; break; }
    }
  }

  const note = rest
    .replace(/\b(spent|paid|bought|out|income|received|got|in|on|for|at|to|the|a|my)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  return { amount, kind, category, method, day, note, matched };
}

/** Several lines pasted at once, one entry per line. Blank lines are skipped. */
export function parseLines(text: string, now = todayFn()): Parsed[] {
  return text.split(/\n+/).map(l => l.trim()).filter(Boolean).map(l => parseLine(l, now));
}

/** A one-line summary of what was understood, for the preview under the box. */
export function describeParsed(p: Parsed, fmt: (v: number, c?: string) => string): string {
  const bits = [
    p.amount ? fmt(p.amount) : "no amount yet",
    p.kind === "income" ? "money in" : "money out",
    p.category ? `${categoryMeta(p.category, p.kind).emoji} ${p.category}` : "no category",
    METHODS.find(([k]) => k === p.method)?.[1].split(" (")[0],
  ].filter(Boolean);
  return bits.join(" · ");
}
