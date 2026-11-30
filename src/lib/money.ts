// Money helpers. Kobo is Nigeria-first: naira (₦) is the default, amounts are written the
// Nigerian way (₦1,250,000), and you can type "5k" or "2.5m" the way people say it. Other
// currencies are optional and are converted to your main currency with rates you control.

export interface Currency { code: string; symbol: string; name: string }
export const CURRENCIES: Currency[] = [
  { code: "NGN", symbol: "₦", name: "Nigerian naira" },
  { code: "USD", symbol: "$", name: "US dollar" },
  { code: "GBP", symbol: "£", name: "British pound" },
  { code: "EUR", symbol: "€", name: "Euro" },
  { code: "CAD", symbol: "CA$", name: "Canadian dollar" },
  { code: "GHS", symbol: "GH₵", name: "Ghanaian cedi" },
  { code: "KES", symbol: "KSh", name: "Kenyan shilling" },
  { code: "ZAR", symbol: "R", name: "South African rand" },
  { code: "XOF", symbol: "CFA", name: "West African CFA franc" },
  { code: "AED", symbol: "AED", name: "UAE dirham" },
  { code: "CNY", symbol: "¥", name: "Chinese yuan" },
];
export const symbolOf = (code: string) => CURRENCIES.find(c => c.code === code)?.symbol ?? code;

const fmtCache = new Map<string, Intl.NumberFormat>();
function nf(currency: string, decimals: number, compact: boolean) {
  const key = `${currency}:${decimals}:${compact}`;
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat("en-NG", compact
      ? { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }
      : { style: "currency", currency, minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    fmtCache.set(key, f);
  }
  return f;
}

/** ₦1,500 · ₦1,500.50 · ₦1.5M (compact) */
export function money(amount: number, currency = "NGN", opts: { compact?: boolean; sign?: boolean } = {}): string {
  if (!Number.isFinite(amount)) return "—";
  const whole = Math.abs(amount % 1) < 0.005;
  let s: string;
  try { s = nf(currency, whole ? 0 : 2, !!opts.compact && Math.abs(amount) >= 10_000).format(amount); }
  catch { s = `${currency} ${amount.toLocaleString("en-NG")}`; }
  // Some engines write "NGN"; the naira sign reads better.
  s = s.replace(/NGN\s?/, "₦");
  return opts.sign && amount > 0 ? `+${s}` : s;
}

/** Reads "1500", "1,500", "₦1.5k", "2.5m", "750 naira" → number (or null). */
export function parseAmount(input: string): number | null {
  const s = input.toLowerCase().replace(/[₦$£€,\s]|naira|ngn/g, "");
  const m = s.match(/^(\d+(?:\.\d+)?)(k|m|b)?$/);
  if (!m) return null;
  const n = Number(m[1]) * ({ k: 1e3, m: 1e6, b: 1e9 }[m[2] as "k" | "m" | "b"] ?? 1);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

/** "12500" → "12,500", keeping a half-typed decimal or a k/m shortcut alone. */
export function withCommas(raw: string): string {
  const m = raw.match(/^(\d+)(\.\d{0,2})?$/);
  return m ? Number(m[1]).toLocaleString("en-NG") + (m[2] ?? "") : raw;
}
/** Only digits, a dot and k/m survive, so the amount box can't hold rubbish. */
export const cleanAmountInput = (v: string) => v.replace(/[,\s₦]/g, "").replace(/[^\d.kmKM]/g, "");

export type Rates = Record<string, number>; // base currency per 1 unit

/** Converts to the main currency. Null when no rate is known for one of the two. */
export function convert(amount: number, from: string, base: string, rates: Rates): number | null {
  if (from === base) return amount;
  const inNgn = from === "NGN" ? amount : rates[from] ? amount * rates[from] : null;
  if (inNgn === null) return null;
  if (base === "NGN") return inNgn;
  return rates[base] ? inNgn / rates[base] : null;
}

// ── Categories that fit life in Nigeria ────────────────────────────────────
export interface Category { name: string; emoji: string; color: string }
export const EXPENSE_CATEGORIES: Category[] = [
  { name: "Food & groceries", emoji: "🛒", color: "#16a34a" },
  { name: "Eating out", emoji: "🍲", color: "#65a30d" },
  { name: "Transport", emoji: "🚌", color: "#0891b2" },
  { name: "Fuel (car)", emoji: "⛽", color: "#0e7490" },
  { name: "Data & airtime", emoji: "📶", color: "#2563eb" },
  { name: "Electricity", emoji: "💡", color: "#ca8a04" },
  { name: "Generator & diesel", emoji: "🔌", color: "#a16207" },
  { name: "Rent & housing", emoji: "🏠", color: "#7c3aed" },
  { name: "Water & utilities", emoji: "🚰", color: "#0284c7" },
  { name: "Cable TV & subscriptions", emoji: "📺", color: "#9333ea" },
  { name: "Tithe & offerings", emoji: "⛪", color: "#4f46e5" },
  { name: "Giving & family support", emoji: "🤝", color: "#db2777" },
  { name: "School fees & education", emoji: "🎓", color: "#c026d3" },
  { name: "Health & pharmacy", emoji: "💊", color: "#dc2626" },
  { name: "Clothing & personal care", emoji: "👕", color: "#e11d48" },
  { name: "Household items", emoji: "🧺", color: "#ea580c" },
  { name: "Bank charges & levies", emoji: "🏦", color: "#64748b" },
  { name: "Business & work", emoji: "💼", color: "#475569" },
  { name: "Contributions (ajo/esusu)", emoji: "🫙", color: "#b45309" },
  { name: "Loan repayment", emoji: "🧾", color: "#be123c" },
  { name: "Loan given", emoji: "🤲", color: "#9f1239" },
  { name: "Events & celebrations", emoji: "🎉", color: "#f59e0b" },
  { name: "Travel", emoji: "✈️", color: "#0d9488" },
  { name: "Entertainment", emoji: "🎬", color: "#8b5cf6" },
  { name: "Other", emoji: "•", color: "#94a3b8" },
];
export const INCOME_CATEGORIES: Category[] = [
  { name: "Salary", emoji: "💰", color: "#16a34a" },
  { name: "Business income", emoji: "🏪", color: "#0d9488" },
  { name: "Side hustle / freelance", emoji: "🧑‍💻", color: "#2563eb" },
  { name: "Gifts", emoji: "🎁", color: "#db2777" },
  { name: "Investment returns", emoji: "📈", color: "#7c3aed" },
  { name: "Refunds", emoji: "↩️", color: "#64748b" },
  { name: "Loan received", emoji: "🏦", color: "#0369a1" },
  { name: "Loan repaid to me", emoji: "🤝", color: "#0f766e" },
  { name: "Other income", emoji: "•", color: "#94a3b8" },
];
/** Always available: where anything uncategorised goes. */
export const KEEP_CATEGORIES = ["Other", "Other income"];

export const METHODS = [
  ["transfer", "Bank transfer"], ["cash", "Cash"], ["pos", "POS"], ["card", "Card"], ["ussd", "USSD"],
  ["wallet", "Mobile wallet (OPay, PalmPay, Moniepoint…)"],
] as const;
export const METHOD_SHORT: Record<string, string> = { transfer: "Transfer", cash: "Cash", pos: "POS", card: "Card", ussd: "USSD", wallet: "Wallet" };
export const methodLabel = (m: string | null) => METHODS.find(([k]) => k === m)?.[1].split(" (")[0] ?? "";

/** Your chosen emoji (own and built-in categories), kept in step with settings by the app shell. */
let customEmoji: Record<string, string> = {};
export const setCustomEmoji = (m: Record<string, string> | undefined) => { customEmoji = m ?? {}; };
/** Built-in categories you've renamed: original name → your new name. */
let customNames: Record<string, string> = {};
export const setCategoryRenames = (m: Record<string, string> | undefined) => { customNames = m ?? {}; };

export function categoryMeta(name: string, kind: "expense" | "income"): Category {
  const list = kind === "expense" ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
  // A built-in keeps its colour even when you rename it or change its icon.
  const found = list.find(c => (customNames[c.name] ?? c.name) === name);
  if (found) return { name, emoji: customEmoji[name] ?? found.emoji, color: found.color };
  // Your own categories get the emoji you picked and a stable colour from the name.
  let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return { name, emoji: customEmoji[name] ?? "•", color: `hsl(${h} 55% 45%)` };
}
/** The emoji to show in a picker: never the bare bullet. */
export const catEmoji = (name: string, kind: "expense" | "income") => {
  const e = categoryMeta(name, kind).emoji;
  return e === "•" ? "🏷️" : e;
};

export const SAVINGS_KINDS = [
  ["bank", "Bank savings account", "🏦"], ["app", "Savings app (PiggyVest, Cowrywise, Kuda…)", "📱"], ["fixed", "Fixed deposit", "🔒"],
  ["tbills", "Treasury bills / bonds", "📜"], ["ajo", "Ajo / esusu / thrift", "🫙"], ["cooperative", "Cooperative", "🤝"],
  ["dollar", "Dollar / foreign savings", "💵"], ["pension", "Pension (RSA voluntary)", "🧓"], ["stocks", "Stocks / mutual funds", "📈"],
  ["crypto", "Crypto", "🪙"], ["cash", "Cash at home", "💴"], ["other", "Other", "•"],
] as const;
export const savingsKind = (k: string) => SAVINGS_KINDS.find(([x]) => x === k) ?? SAVINGS_KINDS[SAVINGS_KINDS.length - 1];

export const LENDER_HINTS = ["GTBank", "Access Bank", "FairMoney", "Carbon", "Palmcredit", "Renmoney", "Branch", "Cooperative", "Salary advance", "Family", "Friend"];
export const OWE_HINTS = ["Tailor", "Mechanic", "Landlord", "Shop / supplier", "Electrician", "Plumber", "Carpenter", "School", "Hospital", "Friend", "Family"];
