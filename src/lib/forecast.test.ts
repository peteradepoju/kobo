import { beforeEach, describe, expect, it } from "vitest";
import { _reset } from "./store";
import { everydayAverage, forecast } from "./forecast";
import type { Bill, Loan, LoanPayment, Transaction } from "./model";

const TODAY = "2027-01-15";
const settings = { base: "NGN", rates: { USD: 1500 }, income: 600_000, incomeCurrency: "NGN" };

const bill = (p: Partial<Bill> & Pick<Bill, "id" | "name" | "amount">): Bill => ({
  currency: "NGN", category: "Bills and utilities", method: "transfer", every: "month",
  start: "2027-01-05", until: null, paid: [], remind: false, remindDays: 2, note: null, archived: false, ...p,
});
const loan = (p: Partial<Loan> & Pick<Loan, "id" | "counterparty" | "principal">): Loan => ({
  kind: "loan", direction: "borrowed", currency: "NGN", interestType: "none", interestValue: 0,
  startDate: "2026-12-01", frequency: "monthly", installments: 3, firstDue: "2027-02-01",
  category: null, note: null, remind: false, closed: false, ...p,
});
const tx = (p: Partial<Transaction> & Pick<Transaction, "amount" | "day">): Transaction => ({
  id: Math.random().toString(36).slice(2), kind: "expense", currency: "NGN", category: "Food & groceries",
  method: "cash", note: null, time: null, loanId: null, billId: null, files: [], ...p,
});

const run = (over: Partial<Parameters<typeof forecast>[0]> = {}) => forecast({
  today: TODAY, months: 6, available: 500_000, settings, bills: [], loans: [], payments: [], transactions: [], ...over,
});

beforeEach(() => _reset());

describe("what everyday spending is based on", () => {
  it("averages whole past months, not the half-finished one", () => {
    const rows = [
      tx({ amount: 300_000, day: "2026-12-10" }),
      tx({ amount: 100_000, day: "2026-11-10" }),
      // This month is half over; counting it would drag the average down.
      tx({ amount: 5_000, day: "2027-01-03" }),
    ];
    const e = everydayAverage(rows, "NGN", {}, TODAY);
    expect(e.months).toBe(2);
    expect(e.amount).toBe(200_000);
  });
  it("leaves out what a bill or a repayment already covers, so nothing counts twice", () => {
    const rows = [
      tx({ amount: 100_000, day: "2026-12-10" }),
      tx({ amount: 750_000, day: "2026-12-11", billId: "b1" }),
      tx({ amount: 800_000, day: "2026-12-12", loanId: "l1" }),
    ];
    expect(everydayAverage(rows, "NGN", {}, TODAY).amount).toBe(100_000);
  });
  it("counts money in as nothing, since it isn't spending", () => {
    const rows = [tx({ amount: 50_000, day: "2026-12-10" }), tx({ kind: "income", amount: 750_000, day: "2026-12-28" })];
    expect(everydayAverage(rows, "NGN", {}, TODAY).amount).toBe(50_000);
  });
  it("says it knows nothing rather than claiming you spend zero", () => {
    expect(everydayAverage([], "NGN", {}, TODAY)).toEqual({ amount: 0, months: 0 });
  });
  it("converts a foreign entry at your rate", () => {
    const e = everydayAverage([tx({ amount: 100, currency: "USD", day: "2026-12-10" })], "NGN", { USD: 1500 }, TODAY);
    expect(e.amount).toBe(150_000);
  });
});

describe("the months ahead", () => {
  it("carries each month's closing into the next month's opening", () => {
    const f = run();
    expect(f.months).toHaveLength(6);
    expect(f.months[0].opening).toBe(500_000);
    expect(f.months[0].closing).toBe(500_000 + 600_000);
    expect(f.months[1].opening).toBe(f.months[0].closing);
    expect(f.months.map(m => m.month)).toEqual(["2027-01", "2027-02", "2027-03", "2027-04", "2027-05", "2027-06"]);
  });

  it("puts each bill in the month it falls, lumpy ones included", () => {
    // The shape of the real problem: rent and a laptop landing in particular months.
    const f = run({
      months: 12,
      bills: [
        bill({ id: "rent", name: "Rent", amount: 600_000, every: "year", start: "2027-05-01", category: "Rent & housing" }),
        bill({ id: "laptop", name: "Yearly big-ticket item", amount: 750_000, every: "year", start: "2027-09-01" }),
      ],
    });
    const may = f.months.find(m => m.month === "2027-05")!;
    const sep = f.months.find(m => m.month === "2027-09")!;
    expect(may.bills).toBe(600_000);
    expect(sep.bills).toBe(750_000);
    expect(f.months.find(m => m.month === "2027-06")!.bills).toBe(0);
    expect(may.due.map(d => d.name)).toEqual(["Rent"]);
  });

  it("calls the month with the least left over the tightest, not the one holding the least cash", () => {
    const f = run({
      months: 12,
      available: 0,
      bills: [bill({ id: "rent", name: "Rent", amount: 600_000, every: "year", start: "2027-05-01" })],
    });
    // May is the month the rent eats, so it is the hardest to get through...
    expect(f.tightest?.month).toBe("2027-05");
    expect(f.tightest!.income - f.tightest!.out).toBe(0);
    // ...while the balance is lowest in January, simply because it is climbing from nothing.
    // Reporting that as "tightest" would be true and useless.
    expect(f.lowest?.month).toBe("2027-01");
  });

  it("points at the low water mark of the balance as well", () => {
    const f = run({
      months: 6,
      available: 3_000_000,
      settings: { ...settings, income: 0 },
      bills: [bill({ id: "r", name: "Rent", amount: 2_500_000, every: "year", start: "2027-03-01" })],
      transactions: [tx({ amount: 200_000, day: "2026-12-10" })],
    });
    // Nothing coming in and ₦200,000 a month going out: the balance falls every month, so
    // the low point is the far end — while March, with the rent in it, is still the hardest.
    expect(f.lowest?.month).toBe("2027-06");
    expect(f.tightest?.month).toBe("2027-03");
    expect(f.shortfall?.month).toBe("2027-03");
  });

  it("names the first month that ends in the red", () => {
    const f = run({
      available: 0,
      settings: { ...settings, income: 100_000 },
      bills: [bill({ id: "big", name: "Yearly fees", amount: 750_000, every: "once", start: "2027-03-10" })],
    });
    expect(f.shortfall?.month).toBe("2027-03");
    expect(f.shortfall!.closing).toBeLessThan(0);
  });

  it("counts what you owe, and not what you are owed", () => {
    const borrowed = loan({ id: "l1", counterparty: "Lender", principal: 300_000 });
    const lent = loan({ id: "l2", counterparty: "A friend", principal: 500_000, direction: "lent", firstDue: "2027-02-01" });
    const f = run({ loans: [borrowed, lent], payments: [] });
    const feb = f.months.find(m => m.month === "2027-02")!;
    expect(feb.repayments).toBe(100_000);       // 300,000 over three instalments
    expect(feb.due.map(d => d.name)).toEqual(["Lender repayment"]);
  });

  it("shrinks a repayment by what has already been paid off it", () => {
    const l = loan({ id: "l1", counterparty: "Cooperative", principal: 300_000 });
    const paid: LoanPayment[] = [{ id: "p1", loanId: "l1", amount: 40_000, day: "2027-01-10", note: null, txId: null }];
    const f = run({ loans: [l], payments: paid });
    expect(f.months.find(m => m.month === "2027-02")!.repayments).toBe(60_000);
  });

  it("brings anything already overdue into this month rather than losing it", () => {
    const f = run({
      bills: [bill({ id: "late", name: "Cable TV", amount: 24_500, every: "month", start: "2026-11-08" })],
    });
    const jan = f.months[0];
    // November, December and January are all still unpaid.
    expect(jan.due.filter(d => d.overdue).length).toBeGreaterThanOrEqual(2);
    expect(jan.bills).toBe(24_500 * 3);
  });

  it("leaves out bills that are archived or already paid", () => {
    const paidOne = bill({ id: "p", name: "Paid", amount: 50_000, every: "month", start: "2027-01-05", paid: [{ due: "2027-01-05", txId: null }] });
    const gone = bill({ id: "a", name: "Archived", amount: 70_000, archived: true });
    const f = run({ bills: [paidOne, gone] });
    expect(f.months[0].bills).toBe(0);
    expect(f.months[1].bills).toBe(50_000);  // February's is still to come
  });

  it("adds everyday spending to every month, from your own history", () => {
    const history = [tx({ amount: 400_000, day: "2026-12-10" }), tx({ amount: 400_000, day: "2026-11-10" })];
    const f = run({ transactions: history });
    expect(f.basedOnMonths).toBe(2);
    expect(f.months[0].everyday).toBe(400_000);
    expect(f.months[0].closing).toBe(500_000 + 600_000 - 400_000);
  });

  it("converts a bill kept in another currency", () => {
    const f = run({ bills: [bill({ id: "s", name: "Software", amount: 29, currency: "USD", every: "month", start: "2027-01-10" })] });
    expect(f.months[0].bills).toBe(29 * 1500);
  });

  it("says plainly when there is no income to project", () => {
    const f = run({ settings: { ...settings, income: 0 } });
    expect(f.noIncome).toBe(true);
    expect(f.months[0].income).toBe(0);
  });

  it("converts a salary that is paid in dollars", () => {
    const f = run({ settings: { ...settings, income: 1000, incomeCurrency: "USD" } });
    expect(f.months[0].income).toBe(1000 * 1500);
  });

  it("stops a bill at its end date", () => {
    const f = run({ bills: [bill({ id: "x", name: "Course", amount: 60_000, every: "month", start: "2027-01-05", until: "2027-02-28" })] });
    expect(f.months[0].bills).toBe(60_000);
    expect(f.months[1].bills).toBe(60_000);
    expect(f.months[2].bills).toBe(0);
  });
});

describe("what it totals up", () => {
  it("adds every bill and repayment in the window, so you know what must be found", () => {
    const f = run({
      months: 12,
      bills: [
        bill({ id: "m", name: "Internet", amount: 25_000, every: "month", start: "2027-01-03" }),
        bill({ id: "y", name: "Rent", amount: 600_000, every: "year", start: "2027-05-01" }),
      ],
    });
    // Twelve months of internet, plus the one rent.
    expect(f.totalDue).toBe(25_000 * 12 + 600_000);
  });
  it("counts nothing when nothing is owed", () => {
    expect(run().totalDue).toBe(0);
  });
});

describe("following the plan instead of the habit", () => {
  const history = [tx({ amount: 400_000, day: "2026-12-10" }), tx({ amount: 400_000, day: "2026-11-10" })];

  it("uses what is planned, not what was spent, when a plan is given", () => {
    const f = run({ transactions: history, plan: { everyday: 250_000, savings: 0 } });
    expect(f.basis).toBe("plan");
    expect(f.months[0].everyday).toBe(250_000);
    expect(f.months[0].closing).toBe(500_000 + 600_000 - 250_000);
  });

  it("falls back to the habit when there is no plan", () => {
    const f = run({ transactions: history });
    expect(f.basis).toBe("history");
    expect(f.months[0].everyday).toBe(400_000);
  });

  it("keeps what is set aside out of everyday, and still takes it off the cash", () => {
    const f = run({ plan: { everyday: 100_000, savings: 180_000 } });
    const m = f.months[0];
    expect(m.everyday).toBe(100_000);
    expect(m.savings).toBe(180_000);
    expect(m.out).toBe(280_000);
    expect(m.closing).toBe(500_000 + 600_000 - 280_000);
  });

  it("does not count a bill twice: the plan hands over only what is uncommitted", () => {
    // A ₦25,000 monthly bill is projected on its own date; the plan's everyday excludes it.
    const f = run({
      bills: [bill({ id: "net", name: "Internet", amount: 25_000, every: "month", start: "2027-01-03" })],
      plan: { everyday: 70_000, savings: 0 },
    });
    const m = f.months[0];
    expect(m.bills).toBe(25_000);
    expect(m.everyday).toBe(70_000);
    expect(m.out).toBe(95_000);
  });

  it("counts the months ahead as tighter once savings is taken seriously", () => {
    const without = run({ plan: { everyday: 300_000, savings: 0 } });
    const with_ = run({ plan: { everyday: 300_000, savings: 200_000 } });
    expect(with_.months[0].closing).toBe(without.months[0].closing - 200_000);
  });

  it("reports no history months when the plan is doing the work", () => {
    const f = run({ plan: { everyday: 10_000, savings: 0 } });
    expect(f.basedOnMonths).toBe(0);
  });
});
