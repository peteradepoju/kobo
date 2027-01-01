// What Kobo keeps. Every record is synced field by field (crdt.ts), so each one carries
// an id and may carry `deleted`. Money is stored as a plain number in the record's own
// currency; conversion to your main currency happens when things are added up (compute.ts).

/** Money out or money in, the thing you record most. */
export interface Transaction {
  id: string;
  kind: "expense" | "income";
  amount: number;
  currency: string;
  category: string;
  /** How it was paid: transfer, cash, pos, card, ussd, wallet. Null for income. */
  method: string | null;
  note: string | null;
  /** When it happened: a local day, "YYYY-MM-DD". */
  day: string;
  /** "HH:MM", or null when you only gave the day. */
  time: string | null;
  /** Set when this entry came from paying a loan, a bill or something you owed. */
  loanId: string | null;
  billId: string | null;
  /** Receipt photos (file ids, see `files`). */
  files: string[];
  deleted?: boolean;
}

/**
 * A monthly spending limit for one category. Repeats every month.
 *
 * `ceiling` is a different thing from `amount`, and the difference matters: the amount is what
 * you plan to spend, the ceiling is the most you are willing to let this category be as a share
 * of what you earn (0–1). A ceiling moves with your income; an amount doesn't. Keeping both
 * lets the plan say "this is within what you allowed" rather than only "this is the figure".
 */
export interface Budget { id: string; category: string; amount: number; ceiling?: number | null; deleted?: boolean }

/**
 * A standing share of income promised before anything else: a tithe, what goes to savings, a
 * buffer for the things nobody plans for. Kept as a percentage rather than an amount so that a
 * rise, or a move in the exchange rate, carries it along without being retyped.
 */
export interface Rule {
  id: string;
  name: string;
  /** Share of monthly income, 0–1. */
  percent: number;
  /**
   * Where it lands. "spend" means it is money going out under `category`, and any budget for
   * that category is taken as covering it. "savings" means it is set aside, not spent.
   */
  kind: "spend" | "savings";
  category: string | null;
  note: string | null;
  deleted?: boolean;
}

/** Where savings are kept: a bank account, PiggyVest, ajo, dollars, cash at home. */
export interface Place {
  id: string; name: string; kind: string; currency: string; description: string | null;
  goal: number | null; goalDate: string | null; archived: boolean; deleted?: boolean;
}
/** A deposit, withdrawal or interest payment in one savings place. */
export interface Entry {
  id: string; placeId: string; kind: "deposit" | "withdrawal" | "interest";
  amount: number; note: string | null; day: string; time: string | null; deleted?: boolean;
}

/**
 * Money borrowed or lent (`kind` "loan"), or money owed that isn't a loan (`kind` "owe"):
 * a price agreed with a tailor, a balance at the shop. "owe" has no interest and one payment.
 */
export interface Loan {
  id: string;
  kind: "loan" | "owe";
  direction: "borrowed" | "lent";
  counterparty: string;
  principal: number;
  currency: string;
  interestType: "none" | "monthlyPercent" | "totalPercent" | "amount";
  interestValue: number;
  startDate: string;
  frequency: "once" | "weekly" | "monthly";
  installments: number;
  /** First repayment date, or the pay-by date of something owed. Null for "no date yet". */
  firstDue: string | null;
  /** The budget category to use when it is paid. */
  category: string | null;
  note: string | null;
  remind: boolean;
  closed: boolean;
  deleted?: boolean;
}
export interface LoanPayment {
  id: string; loanId: string; amount: number; day: string; note: string | null;
  /** The matching budget entry, if one was recorded. */
  txId: string | null; deleted?: boolean;
}

/**
 * Something that comes round again: rent, a subscription, data, school fees.
 * Kobo works out each due date and you mark it paid, which records the expense.
 */
export interface Bill {
  id: string;
  name: string;
  amount: number;
  currency: string;
  category: string;
  method: string | null;
  /** How often: monthly on a day of the month, weekly on a weekday, yearly on a date, or one-off. */
  every: "week" | "month" | "quarter" | "year" | "once";
  /** The first due date; later ones are counted from it. */
  start: string;
  /** Stop after this date (optional). */
  until: string | null;
  /** Which due dates have been paid, newest first: { due, txId }. */
  paid: { due: string; txId: string | null }[];
  remind: boolean;
  /** Days before the due date to remind you. */
  remindDays: number;
  note: string | null;
  archived: boolean;
  deleted?: boolean;
}

/** A receipt photo or document. The bytes live on the device and in the Drive folder. */
export interface FileRec { id: string; name: string; type: string; size: number; driveId: string | null; at: string; deleted?: boolean }

export interface Settings {
  id: "main";
  /** Totals, budgets and charts are shown in this currency. */
  base: string;
  /** Exchange rates, as "base currency per one unit", and which ones you set yourself. */
  rates: Record<string, number>;
  manualRates: Record<string, boolean>;
  ratesUpdated: string | null;
  /** Fetch the daily rate feed (open.er-api.com). Off means your own rates only. */
  ratesAuto: boolean;
  /** Money you had before you started recording, added to the available balance. */
  opening: number;
  /**
   * What you expect to come in each month, for the forecast. Kept in its own currency
   * because a salary paid in dollars moves with the rate, and the naira figure should
   * move with it rather than being typed again.
   */
  income: number;
  incomeCurrency: string;
  /** The day of the month it lands, 1-31, or 0 when you'd rather not say. */
  payday: number;
  /** Share of earned extra income to hold back for tax, 0–1. */
  taxShare: number;
  /** A gift at or under this is simply yours — no split. 0 turns that off. */
  smallGift: number;
  /** Your own categories, and the built-in ones you've hidden. */
  ownExpense: string[];
  ownIncome: string[];
  hiddenCategories: string[];
  categoryEmoji: Record<string, string>;
  /** Built-in categories you've renamed: original name → your new name. */
  categoryRenames: Record<string, string>;
  /** Your Gemini key, for reading receipts and loose sentences. Device and your Drive only. */
  geminiKey: string;
  geminiModel: string;
  /** Lock: a PIN hashed with PBKDF2, and how long Kobo may sit idle before locking. */
  pinHash: string | null;
  pinSalt: string | null;
  lockAfterMinutes: number;
  /** Write a plan feed (bills and repayments due) into the Drive folder for Cadence to read. */
  feedOn: boolean;
  /** Local reminders for bills and repayments while Kobo is installed. */
  notifyOn: boolean;
  /** Life OS: the token that lets Kobo report what is owed, and pick up what it is asked (lib/lifeos.ts). */
  lifeosToken: string;
  deleted?: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  id: "main",
  base: "NGN",
  rates: {},
  manualRates: {},
  ratesUpdated: null,
  ratesAuto: true,
  opening: 0,
  income: 0,
  incomeCurrency: "NGN",
  payday: 0,
  taxShare: 0,
  smallGift: 0,
  ownExpense: [],
  ownIncome: [],
  hiddenCategories: [],
  categoryEmoji: {},
  categoryRenames: {},
  geminiKey: "",
  geminiModel: "gemini-flash-latest",
  pinHash: null,
  pinSalt: null,
  lockAfterMinutes: 5,
  feedOn: false,
  notifyOn: true,
  lifeosToken: "",
};

export interface Collections {
  transactions: Transaction;
  budgets: Budget;
  rules: Rule;
  places: Place;
  entries: Entry;
  loans: Loan;
  payments: LoanPayment;
  bills: Bill;
  files: FileRec;
  settings: Settings;
}
export type CollName = keyof Collections;
export const COLLECTIONS: CollName[] = ["transactions", "budgets", "rules", "places", "entries", "loans", "payments", "bills", "files", "settings"];

/** A short, sortable id. Random enough for one person's devices. */
export function newId(): string {
  const r = typeof crypto !== "undefined" && crypto.getRandomValues
    ? Array.from(crypto.getRandomValues(new Uint8Array(6)), x => (x % 36).toString(36)).join("")
    : Math.random().toString(36).slice(2, 8);
  return Date.now().toString(36) + r;
}
