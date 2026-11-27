import { beforeEach, describe, expect, it } from "vitest";
import { _reset, all, settings } from "./store";
import { ImportError, describeBackup, importBackup, lagosDayTime, readBackup } from "./import-selah";

const backup = {
  format: "kobo.money-backup/1",
  app: "selah",
  exported_at: "2026-11-27T10:00:00.000Z",
  settings: {
    base: "NGN",
    rates: { rates: { USD: 1520 }, manual: { USD: true }, updated: "2026-11-27T00:00:00.000Z" },
    categories: { expense: ["Tailoring"], income: [], hidden: ["Travel"], emoji: { Tailoring: "🧵" } },
    opening: { amount: 100, currency: "USD" },
  },
  transactions: [{
    id: "t-1", kind: "expense", amount: 12500, currency: "NGN", category: "Food & groceries", method: "cash",
    note: "Market", occurred_at: "2026-11-20T08:30:00.000Z", time_known: true, loan_id: null, checklist_id: null,
  }, {
    id: "t-2", kind: "income", amount: 450000, currency: "NGN", category: "Salary", method: null,
    note: null, occurred_at: "2026-11-25T11:00:00.000Z", time_known: false, loan_id: null, checklist_id: null,
  }],
  budgets: [{ id: "b-1", category: "Food & groceries", amount: 80000 }],
  savings_places: [{
    id: "p-1", name: "PiggyVest", kind: "app", currency: "NGN", description: "Safelock", goal: 1000000,
    goal_date: "2027-03-01", archived_at: null,
  }],
  savings_entries: [{ id: "e-1", place_id: "p-1", kind: "deposit", amount: 50000, note: null, occurred_at: "2026-11-01T09:00:00.000Z" }],
  loans: [{
    id: "l-1", kind: "loan", direction: "borrowed", counterparty: "FairMoney", principal: 100000, currency: "NGN",
    interest_type: "monthly_percent", interest_value: 5, start_date: "2026-10-01", frequency: "monthly",
    installments: 4, first_due: "2026-11-01", category: null, note: "School fees", remind: true, closed_at: null,
  }],
  loan_payments: [{ id: "lp-1", loan_id: "l-1", amount: 30000, paid_on: "2026-11-01", note: null, transaction_id: "t-9" }],
};

beforeEach(() => _reset());

describe("reading the file", () => {
  it("refuses something that isn't JSON", () => {
    expect(() => readBackup("not json")).toThrow(ImportError);
  });
  it("refuses a file from some other app", () => {
    expect(() => readBackup(JSON.stringify({ format: "someone-else/2", transactions: [] }))).toThrow(/doesn't know how to read/);
  });
  it("refuses a file with nothing in it", () => {
    expect(() => readBackup(JSON.stringify({ format: "kobo.money-backup/1" }))).toThrow(/nothing to import/);
  });
  it("accepts the real thing, and describes it before anything is written", () => {
    const b = readBackup(JSON.stringify(backup));
    expect(describeBackup(b)).toMatchObject({ transactions: 2, loans: 1, from: "2026-11-20", to: "2026-11-25", base: "NGN" });
    expect(all("transactions")).toHaveLength(0);
  });
});

describe("UTC moments become the Lagos days they were recorded as", () => {
  it("keeps the day and the time of day", () => {
    expect(lagosDayTime("2026-11-20T08:30:00.000Z")).toEqual({ day: "2026-11-20", time: "09:30" });
  });
  it("puts a late-evening UTC entry on the next Lagos day, as Selah showed it", () => {
    expect(lagosDayTime("2026-11-20T23:30:00.000Z")).toEqual({ day: "2026-11-21", time: "00:30" });
  });
  it("falls back to today rather than throwing on a broken date", () => {
    expect(lagosDayTime("nonsense").day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("importing", () => {
  it("brings every kind of row across", () => {
    const counts = importBackup(backup);
    expect(counts).toMatchObject({ transactions: 2, budgets: 1, places: 1, entries: 1, loans: 1, payments: 1, settings: true });
    expect(all("transactions")).toHaveLength(2);
    expect(all("loans")[0]).toMatchObject({ counterparty: "FairMoney", interestType: "monthlyPercent", interestValue: 5, frequency: "monthly", installments: 4, remind: true, closed: false });
    expect(all("payments")[0]).toMatchObject({ loanId: "l-1", day: "2026-11-01", txId: "t-9" });
    expect(all("places")[0]).toMatchObject({ name: "PiggyVest", goal: 1000000, goalDate: "2027-03-01", archived: false });
  });
  it("keeps 'the day only' entries without inventing a time", () => {
    importBackup(backup);
    const salary = all("transactions").find(t => t.category === "Salary")!;
    expect(salary.time).toBe(null);
    expect(salary.day).toBe("2026-11-25");
    expect(salary.method).toBe(null);
  });
  it("carries your currency, your rates and your own categories", () => {
    importBackup(backup);
    const s = settings();
    expect(s.rates.USD).toBe(1520);
    expect(s.manualRates.USD).toBe(true);
    expect(s.ownExpense).toContain("Tailoring");
    expect(s.hiddenCategories).toContain("Travel");
    expect(s.categoryEmoji.Tailoring).toBe("🧵");
  });
  it("converts a starting balance that was kept in another currency", () => {
    importBackup(backup);
    expect(settings().opening).toBe(152_000); // $100 at 1520
  });
  it("can be run twice without doubling your history", () => {
    importBackup(backup);
    importBackup(backup);
    expect(all("transactions")).toHaveLength(2);
    expect(all("loans")).toHaveLength(1);
  });
  it("skips rows with nothing to hang them on", () => {
    const counts = importBackup({
      ...backup,
      savings_entries: [{ id: "e-2", place_id: null, kind: "deposit", amount: 5 }],
      loan_payments: [{ id: "lp-2", amount: 10 }],
    } as never);
    expect(counts.entries).toBe(0);
    expect(counts.payments).toBe(0);
  });
});
