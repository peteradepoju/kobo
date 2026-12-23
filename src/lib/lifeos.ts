import { addTransaction, editTransaction, payBill, payLoan } from "./actions";
import { today as todayFn } from "./dates";
import { buildFeed, type FeedItem } from "./feed";
import { get, put, settings } from "./store";

/**
 * Life OS, from Kobo.
 *
 * Kobo already writes a plan feed for Cadence: bills and repayments with
 * the date they are actually due. This is the same honesty pointed at Life
 * OS, and it goes both ways. While Kobo is open it says what is owed and
 * when, and takes away anything Life OS has been asked to pass on.
 *
 * Money is the reason to be careful here, not the reason to refuse. Every
 * request runs through actions.ts, where the rules already live: paying a
 * bill records the expense against the right category, in the bill's own
 * currency, on the day it was due. Nothing invents an amount. A request
 * that does not name a figure Kobo can stand behind comes back refused
 * with the reason, and the figure stays as it was.
 *
 * The token is made in Life OS → Your apps and pasted into Settings.
 */

const ENDPOINT = "https://peter-life-os.vercel.app/api/bridge";

export interface Ask { id: string; what: string; detail: Record<string, unknown>; says: string | null }
export interface Did { id: string; ok: boolean; result?: unknown }
export interface Summary {
  headline: string;
  counts: Record<string, number>;
  things: { id: string; title: string; when?: string; status?: string }[];
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[, ]/g, "")) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

// ── What Kobo says about itself ────────────────────────────────────────────

export function summarise(feed: FeedItem[], ref = todayFn()): Summary {
  const weekEnd = new Date(Date.parse(`${ref}T00:00:00Z`) + 7 * 86400_000).toISOString().slice(0, 10);
  const late = feed.filter(i => i.due < ref);
  const now = feed.filter(i => i.due === ref);
  const week = feed.filter(i => i.due > ref && i.due <= weekEnd);

  const headline = late.length
    ? `${late.length} payment${late.length === 1 ? "" : "s"} missed`
    : now.length
      ? `${now.length} to pay today`
      : week.length
        ? `${week.length} to pay this week`
        : "nothing due";

  return {
    headline,
    counts: {
      missed: late.length,
      "due today": now.length,
      "this week": week.length,
      "coming up": feed.length,
    },
    things: [...feed]
      .sort((a, b) => a.due.localeCompare(b.due))
      .slice(0, 20)
      .map(i => ({
        id: i.id,
        title: i.title,
        when: i.due,
        status: i.due < ref ? "missed" : undefined,
      })),
  };
}

// ── What a request points at ───────────────────────────────────────────────

export type Ref =
  | { kind: "bill"; id: string; due: string }
  | { kind: "loan"; id: string; due: string }
  | { kind: "tx"; id: string };

/**
 * Feed ids carry what they are: `bill:<id>:<due>`, `loan:<id>:<due>`.
 * Anything else is taken as a transaction id. A bill without a due date
 * is not a payment — there is nothing to mark paid — so it is refused
 * rather than guessed at.
 */
export function parseRef(raw: unknown): Ref | null {
  const s = str(raw);
  if (!s) return null;
  const [head, id, due] = s.split(":");
  if ((head === "bill" || head === "loan") && id && /^\d{4}-\d{2}-\d{2}$/.test(due ?? "")) {
    return { kind: head, id, due };
  }
  if (head === "bill" || head === "loan") return null;
  return { kind: "tx", id: s };
}

async function carryOut(ask: Ask): Promise<Did> {
  const refused = (why: string): Did => ({ id: ask.id, ok: false, result: { why } });

  switch (ask.what) {
    case "close": {
      const ref = parseRef(ask.detail.id);
      if (!ref) return refused("A payment needs its id from Kobo, which says the bill and the date it was due.");
      if (ref.kind === "bill") {
        const bill = get("bills", ref.id);
        if (!bill) return refused("That bill is not here any more.");
        if (bill.paid.some(p => p.due === ref.due)) {
          return { id: ask.id, ok: true, result: { already: true, bill: bill.name, due: ref.due } };
        }
        const tx = payBill(bill, ref.due, { amount: num(ask.detail.amount) ?? undefined });
        return { id: ask.id, ok: true, result: { paid: bill.name, due: ref.due, amount: tx?.amount ?? bill.amount } };
      }
      if (ref.kind === "loan") {
        const loan = get("loans", ref.id);
        if (!loan) return refused("That loan is not here any more.");
        const amount = num(ask.detail.amount);
        // A loan instalment can be part-paid, so Kobo will not assume the
        // figure: an amount nobody typed is worse than a question.
        if (!amount) return refused(`How much was paid towards ${loan.counterparty}? Kobo will not assume the amount on a loan.`);
        payLoan(loan, amount, { day: ref.due, note: str(ask.detail.notes) || undefined });
        return { id: ask.id, ok: true, result: { paid: loan.counterparty, amount } };
      }
      return refused("Kobo can mark a bill or a loan repayment as paid, nothing else.");
    }

    case "add": {
      const amount = num(ask.detail.amount);
      if (!amount) return refused("An entry needs an amount.");
      const kind = str(ask.detail.kind) === "income" ? "income" : "expense";
      const tx = addTransaction({
        kind, amount,
        currency: str(ask.detail.currency) || settings().base,
        category: str(ask.detail.category) || undefined,
        note: str(ask.detail.notes) || str(ask.detail.title) || str(ask.says) || undefined,
        day: /^\d{4}-\d{2}-\d{2}$/.test(str(ask.detail.when)) ? str(ask.detail.when) : undefined,
      });
      return { id: ask.id, ok: true, result: { added: tx.id, amount: tx.amount, category: tx.category } };
    }

    case "note": {
      const note = str(ask.detail.notes) || str(ask.says);
      const ref = parseRef(ask.detail.id);
      if (!note || !ref) return refused("A note needs something to say and something to say it about.");
      if (ref.kind === "tx") {
        const tx = get("transactions", ref.id);
        if (!tx) return refused("Nothing here with that id.");
        editTransaction(tx.id, { note: tx.note ? `${tx.note} — ${note}` : note });
        return { id: ask.id, ok: true, result: { noted: tx.id } };
      }
      const bill = get("bills", ref.id);
      if (!bill) return refused("That bill is not here any more.");
      put("bills", bill.id, { note: bill.note ? `${bill.note} — ${note}` : note });
      return { id: ask.id, ok: true, result: { noted: bill.id } };
    }

    case "update":
      // Changing a recorded figure from outside the app is the one thing
      // Kobo will not do: the number in front of you is the number you
      // entered, and nothing in Life OS knows better.
      return refused("Kobo does not change a recorded amount from outside. Open it and edit the entry.");

    default:
      return refused(`Kobo does not know how to "${ask.what}".`);
  }
}

// ── The conversation ───────────────────────────────────────────────────────

export const lifeOsToken = (): string => str(settings().lifeosToken);

async function say(token: string, body: unknown): Promise<{ requests?: Ask[] }> {
  const r = await fetch(ENDPOINT, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`Life OS said ${r.status}`);
  return await r.json() as { requests?: Ask[] };
}

export async function talkToLifeOs(): Promise<{ said: boolean; carried: number }> {
  const token = lifeOsToken();
  if (!token || !navigator.onLine) return { said: false, carried: 0 };

  const first = await say(token, { state: summarise(buildFeed(60)) });
  const asks = first.requests ?? [];
  if (!asks.length) return { said: true, carried: 0 };

  const done: Did[] = [];
  for (const ask of asks) {
    try { done.push(await carryOut(ask)); }
    catch (e) { done.push({ id: ask.id, ok: false, result: { why: (e as Error).message } }); }
  }
  await say(token, { state: summarise(buildFeed(60)), done });
  return { said: true, carried: done.length };
}

let started = false;
let last = 0;

/** On opening, on coming back to the front, and every five minutes in front of you. */
export function startLifeOs() {
  if (started) return;
  started = true;
  const go = () => {
    if (document.visibilityState !== "visible") return;
    if (Date.now() - last < 60_000) return;
    last = Date.now();
    void talkToLifeOs().catch(() => { /* Life OS being down is not Kobo's problem */ });
  };
  document.addEventListener("visibilitychange", go);
  window.addEventListener("online", go);
  setInterval(go, 5 * 60_000);
  go();
}
