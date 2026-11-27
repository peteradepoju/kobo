import { beforeEach, describe, expect, it } from "vitest";
import { balance, insights, owing, placeBalance, savingsTotal, summarize, toCsv } from "./compute";
import type { Entry, Loan, LoanPayment, Place, Transaction } from "./model";

const tx = (p: Partial<Transaction> & Pick<Transaction, "amount">): Transaction => ({
  id: Math.random().toString(36).slice(2), kind: "expense", currency: "NGN", category: "Other", method: "cash",
  note: null, day: "2026-03-05", time: null, loanId: null, billId: null, files: [], ...p,
});
const entry = (p: Partial<Entry> & Pick<Entry, "amount">): Entry => ({
  id: Math.random().toString(36).slice(2), placeId: "p1", kind: "deposit", note: null, day: "2026-03-10", time: null, ...p,
});
const place = (p: Partial<Place> = {}): Place => ({
  id: "p1", name: "PiggyVest", kind: "app", currency: "NGN", description: null, goal: null, goalDate: null, archived: false, ...p,
});

describe("a month's figures", () => {
  const places = [place()];
  const rates = { USD: 1500 };
  let rows: Transaction[];
  beforeEach(() => {
    rows = [
      tx({ kind: "income", amount: 400_000, category: "Salary", day: "2026-03-01" }),
      tx({ amount: 50_000, category: "Food & groceries", day: "2026-03-02" }),
      tx({ amount: 20_000, category: "Transport", day: "2026-03-02" }),
      tx({ amount: 100, currency: "USD", category: "Entertainment", day: "2026-03-03" }),
      tx({ amount: 9_000, category: "Food & groceries", day: "2026-02-28" }),  // last month
    ];
  });
  it("counts only the month asked for", () => {
    const s = summarize("2026-03", rows, places, [], "NGN", rates);
    expect(s.tx).toHaveLength(4);
    expect(s.income).toBe(400_000);
    expect(s.expense).toBe(220_000); // 50k + 20k + $100 at 1500
  });
  it("adds up spending per category and per day", () => {
    const s = summarize("2026-03", rows, places, [], "NGN", rates);
    expect(s.byCategory.get("Food & groceries")).toBe(50_000);
    expect(s.byDay.get("2026-03-02")).toBe(70_000);
  });
  it("leaves out what it has no rate for, and says how many", () => {
    const s = summarize("2026-03", [...rows, tx({ amount: 5, currency: "KES" })], places, [], "NGN", rates);
    expect(s.missing).toBe(1);
    expect(s.expense).toBe(220_000);
  });
  it("keeps borrowed money out of what you earned", () => {
    const s = summarize("2026-03", [tx({ kind: "income", amount: 100_000, category: "Loan received", loanId: "l1" })], places, [], "NGN", {});
    expect(s.income).toBe(100_000);
    expect(s.borrowed).toBe(100_000);
  });
  it("counts deposits as saved and withdrawals against them, but not interest", () => {
    const entries = [entry({ amount: 30_000 }), entry({ amount: 10_000, kind: "withdrawal" }), entry({ amount: 500, kind: "interest" })];
    expect(summarize("2026-03", [], places, entries, "NGN", {}).saved).toBe(20_000);
  });
});

describe("what you can actually spend", () => {
  it("starts from what you had, adds money in, takes out spending and savings", () => {
    const b = balance(
      [tx({ kind: "income", amount: 500_000 }), tx({ amount: 120_000 })],
      [place()], [entry({ amount: 100_000 })], "NGN", {}, 50_000,
    );
    expect(b.available).toBe(330_000);
    expect(b.start).toBe(50_000);
    expect(b.toSavings).toBe(100_000);
  });
  it("leaves interest inside savings instead of taking it off what you can spend", () => {
    const b = balance([], [place()], [entry({ amount: 1_000, kind: "interest" })], "NGN", {});
    expect(b.available).toBe(0);
  });
});

describe("savings", () => {
  it("adds up one place in its own currency", () => {
    const entries = [entry({ amount: 50_000 }), entry({ amount: 20_000, kind: "withdrawal" }), entry({ amount: 1_000, kind: "interest" })];
    expect(placeBalance(entries, "p1")).toBe(31_000);
  });
  it("adds every place up in your main currency, and skips archived ones", () => {
    const places = [place(), place({ id: "p2", currency: "USD" }), place({ id: "p3", archived: true })];
    const entries = [entry({ amount: 100_000 }), entry({ placeId: "p2", amount: 100 }), entry({ placeId: "p3", amount: 999 })];
    const t = savingsTotal(places, entries, "NGN", { USD: 1500 });
    expect(t.total).toBe(250_000);
    expect(t.missing).toBe(0);
  });
  it("counts the places it couldn't convert", () => {
    const t = savingsTotal([place({ currency: "KES" })], [entry({ amount: 10 })], "NGN", {});
    expect(t.missing).toBe(1);
    expect(t.total).toBe(0);
  });
});

describe("what you owe and are owed", () => {
  const loan = (p: Partial<Loan> = {}): Loan => ({
    id: "l1", kind: "loan", direction: "borrowed", counterparty: "FairMoney", principal: 100_000, currency: "NGN",
    interestType: "none", interestValue: 0, startDate: "2026-01-10", frequency: "monthly", installments: 2,
    firstDue: null, category: null, note: null, remind: false, closed: false, ...p,
  });
  const pay = (p: Partial<LoanPayment> & Pick<LoanPayment, "amount">): LoanPayment => ({
    id: Math.random().toString(36).slice(2), loanId: "l1", day: "2026-02-10", note: null, txId: null, ...p,
  });

  it("separates loans from other money owed, and money owed to you", () => {
    const loans = [
      loan(),
      loan({ id: "l2", kind: "owe", principal: 25_000, counterparty: "Tailor", firstDue: "2026-02-01" }),
      loan({ id: "l3", direction: "lent", principal: 40_000, counterparty: "Chidi" }),
    ];
    const o = owing(loans, [], "NGN", {}, "2026-03-01");
    expect(o.owe).toBe(125_000);
    expect(o.oweLoans).toBe(100_000);
    expect(o.oweOther).toBe(25_000);
    expect(o.owed).toBe(40_000);
    expect(o.count).toBe(2);
    expect(o.overdue).toBe(true);
  });
  it("takes payments off, and drops a loan once it's settled", () => {
    const o = owing([loan()], [pay({ amount: 100_000 })], "NGN", {}, "2026-03-01");
    expect(o.owe).toBe(0);
    expect(o.open).toHaveLength(0);
  });
  it("leaves a closed loan out even when something is still owing on paper", () => {
    const o = owing([loan({ closed: true })], [], "NGN", {}, "2026-03-01");
    expect(o.owe).toBe(0);
  });
  it("points at the repayment due soonest", () => {
    const loans = [loan({ firstDue: "2026-05-01" }), loan({ id: "l2", firstDue: "2026-04-01", counterparty: "Carbon" })];
    expect(owing(loans, [], "NGN", {}, "2026-03-01").next?.loan.counterparty).toBe("Carbon");
  });
  it("converts what's left into your main currency", () => {
    const o = owing([loan({ currency: "USD", principal: 100 })], [], "NGN", { USD: 1500 }, "2026-03-01");
    expect(o.owe).toBe(150_000);
  });
});

describe("the lines on the overview", () => {
  const fmt = (v: number) => `₦${Math.round(v)}`;
  const empty = summarize("2026-02", [], [], [], "NGN", {});
  it("says when a budget is blown, and by how much", () => {
    const s = summarize("2026-03", [tx({ amount: 60_000, category: "Food & groceries" })], [], [], "NGN", {});
    const lines = insights(s, empty, [{ category: "Food & groceries", amount: 50_000 }], fmt, "2026-03-20");
    expect(lines[0]).toContain("₦10000 over");
  });
  it("compares with last month only when there's something to compare", () => {
    const march = summarize("2026-03", [tx({ amount: 100_000 })], [], [], "NGN", {});
    const feb = summarize("2026-02", [tx({ amount: 50_000, day: "2026-02-10" })], [], [], "NGN", {});
    expect(insights(march, feb, [], fmt, "2026-03-20").some(l => l.includes("up 100%"))).toBe(true);
    expect(insights(march, empty, [], fmt, "2026-03-20").some(l => l.includes("up "))).toBe(false);
  });
  it("says nothing at all about an empty month", () => {
    expect(insights(empty, empty, [], fmt, "2026-02-20")).toEqual([]);
  });
  it("never runs on past five lines", () => {
    const s = summarize("2026-03", [
      tx({ kind: "income", amount: 500_000, category: "Salary" }),
      tx({ amount: 60_000, category: "Food & groceries" }),
      tx({ amount: 40_000, category: "Transport" }),
      tx({ kind: "income", amount: 100_000, category: "Loan received", loanId: "l1" }),
    ], [place()], [entry({ amount: 100_000 })], "NGN", {});
    const budgets = [{ category: "Food & groceries", amount: 10_000 }, { category: "Transport", amount: 10_000 }];
    expect(insights(s, empty, budgets, fmt, "2026-03-20").length).toBeLessThanOrEqual(5);
  });
});

describe("CSV", () => {
  it("quotes what would otherwise break a column", () => {
    expect(toCsv([["a", 'say "hi"', "one,two"], ["line\nbreak", null, 5]]))
      .toBe('a,"say ""hi""","one,two"\n"line\nbreak",,5');
  });
});
