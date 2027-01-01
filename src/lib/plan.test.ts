import { describe, expect, it } from "vitest";
import { buildPlan, committedByCategory } from "./plan";
import type { Bill, Budget, Rule } from "./model";

const INCOME = 500_000;
const rule = (p: Partial<Rule> & Pick<Rule, "id" | "name" | "percent">): Rule =>
  ({ kind: "spend", category: null, note: null, ...p });
const budget = (category: string, amount: number, ceiling: number | null = null): Budget =>
  ({ id: category, category, amount, ceiling });
const bill = (p: Partial<Bill> & Pick<Bill, "id" | "name" | "amount" | "category">): Bill => ({
  currency: "NGN", method: "transfer", every: "month", start: "2027-01-05", until: null,
  paid: [], remind: false, remindDays: 2, note: null, archived: false, ...p,
});

const plan = (over: Partial<Parameters<typeof buildPlan>[0]> = {}) =>
  buildPlan({ income: INCOME, rules: [], budgets: [], bills: [], base: "NGN", rates: { USD: 1500 }, ...over });

describe("what the bills already commit", () => {
  it("spreads each cadence over a month and groups by category", () => {
    const m = committedByCategory([
      bill({ id: "a", name: "Internet", amount: 25_000, category: "Data & airtime" }),
      bill({ id: "b", name: "Airtime", amount: 5_000, category: "Data & airtime" }),
      bill({ id: "c", name: "Service", amount: 60_000, category: "Transport", every: "quarter" }),
    ], [], [], "NGN", {});
    expect(m.get("Data & airtime")).toBe(30_000);
    expect(m.get("Transport")).toBe(20_000);   // a quarterly bill is a third of it each month
  });
  it("leaves out archived bills, and converts foreign ones", () => {
    const m = committedByCategory([
      bill({ id: "a", name: "Old", amount: 90_000, category: "Leisure", archived: true }),
      bill({ id: "b", name: "Tools", amount: 20, currency: "USD", category: "Business & work" }),
    ], [], [], "NGN", { USD: 1500 });
    expect(m.has("Leisure")).toBe(false);
    expect(m.get("Business & work")).toBe(30_000);
  });
});

describe("the three answers a plan can give", () => {
  it("says it is balanced when everything is promised", () => {
    const p = plan({ rules: [rule({ id: "r1", name: "Savings", percent: 1, kind: "savings" })] });
    expect(p.planned).toBe(500_000);
    expect(p.leftToAssign).toBe(0);
    expect(p.verdict).toBe("balanced");
  });
  it("says what is still unassigned", () => {
    const p = plan({ budgets: [budget("Food & groceries", 120_000)] });
    expect(p.leftToAssign).toBe(380_000);
    expect(p.verdict).toBe("unassigned");
  });
  it("says when more is promised than earned", () => {
    const p = plan({ budgets: [budget("Rent & housing", 400_000), budget("Food & groceries", 200_000)] });
    expect(p.leftToAssign).toBe(-100_000);
    expect(p.verdict).toBe("over");
  });
  it("refuses to pretend without an income", () => {
    const p = plan({ income: 0, budgets: [budget("Food & groceries", 50_000)] });
    expect(p.verdict).toBe("no-income");
    expect(p.shareUsed).toBe(0);
  });
  it("treats a rounding-sized remainder as balanced, not as a problem", () => {
    const p = plan({ budgets: [budget("Food & groceries", 499_999.6)] });
    expect(p.verdict).toBe("balanced");
  });
});

describe("rules as a share of income", () => {
  it("turns a percentage into this month's amount", () => {
    const p = plan({ rules: [rule({ id: "t", name: "Tithe", percent: 0.1, category: "Tithe & offerings" })] });
    expect(p.rules[0].planned).toBe(50_000);
    expect(p.rules[0].share).toBe(0.1);
  });
  it("moves with income, which is the whole reason it is a percentage", () => {
    const r = [rule({ id: "t", name: "Tithe", percent: 0.1 })];
    expect(plan({ rules: r }).planned).toBe(50_000);
    expect(plan({ rules: r, income: 900_000 }).planned).toBe(90_000);
  });
  it("counts a tithe once, not twice, when its category is budgeted too", () => {
    // The 10% tithe lands in Giving, and Giving is budgeted ₦60,000 which covers it.
    const p = plan({
      rules: [rule({ id: "t", name: "Tithe", percent: 0.1, category: "Giving & family support" })],
      budgets: [budget("Giving & family support", 60_000)],
    });
    expect(p.planned).toBe(60_000);
    expect(p.leftToAssign).toBe(440_000);
  });
  it("adds only the part of a rule its category doesn't cover", () => {
    // Tithe is ₦50,000 but Giving is budgeted only ₦30,000: ₦20,000 is still unpromised elsewhere.
    const p = plan({
      rules: [rule({ id: "t", name: "Tithe", percent: 0.1, category: "Giving & family support" })],
      budgets: [budget("Giving & family support", 30_000)],
    });
    expect(p.planned).toBe(50_000);
  });
  it("adds savings on top, because setting money aside is not spending a category", () => {
    const p = plan({
      rules: [rule({ id: "s", name: "Savings", percent: 0.3, kind: "savings" })],
      budgets: [budget("Food & groceries", 100_000)],
    });
    expect(p.savings).toBe(150_000);
    expect(p.planned).toBe(250_000);
  });
  it("adds a rule with no category on top as well", () => {
    const p = plan({ rules: [rule({ id: "b", name: "Buffer", percent: 0.05 })] });
    expect(p.planned).toBe(25_000);
  });
});

describe("ceilings, which move with income", () => {
  it("turns a share into an amount and says when the plan exceeds it", () => {
    const p = plan({ budgets: [budget("Gadgets", 100_000, 0.12)] });
    expect(p.categories[0].ceiling).toBe(60_000);
    expect(p.categories[0].overCeiling).toBe(true);
    expect(p.overCeiling.map(c => c.label)).toEqual(["Gadgets"]);
  });
  it("is content when the plan sits under the ceiling", () => {
    const p = plan({ budgets: [budget("Gadgets", 50_000, 0.12)] });
    expect(p.categories[0].overCeiling).toBe(false);
    expect(p.overCeiling).toEqual([]);
  });
  it("re-reckons the ceiling when income changes, without the figure being retyped", () => {
    const b = [budget("Gadgets", 100_000, 0.12)];
    expect(plan({ budgets: b }).categories[0].ceiling).toBe(60_000);
    expect(plan({ budgets: b, income: 1_000_000 }).categories[0].ceiling).toBe(120_000);
    expect(plan({ budgets: b, income: 1_000_000 }).categories[0].overCeiling).toBe(false);
  });
});

describe("what the bills say about the plan", () => {
  it("counts a category with bills but no budget at what the bills cost", () => {
    const p = plan({ bills: [bill({ id: "a", name: "Internet", amount: 25_000, category: "Data & airtime" })] });
    expect(p.categories[0].planned).toBe(25_000);
    expect(p.categories[0].committed).toBe(25_000);
    expect(p.planned).toBe(25_000);
  });
  it("flags a budget that its own bills already blow through", () => {
    const p = plan({
      budgets: [budget("Data & airtime", 10_000)],
      bills: [bill({ id: "a", name: "Internet", amount: 25_000, category: "Data & airtime" })],
    });
    expect(p.categories[0].overCommitted).toBe(true);
    expect(p.overCommitted.map(c => c.label)).toEqual(["Data & airtime"]);
    // The plan still reports what was said, so the contradiction is visible rather than hidden.
    expect(p.categories[0].planned).toBe(10_000);
  });
  it("is quiet when the budget covers its bills", () => {
    const p = plan({
      budgets: [budget("Data & airtime", 40_000)],
      bills: [bill({ id: "a", name: "Internet", amount: 25_000, category: "Data & airtime" })],
    });
    expect(p.overCommitted).toEqual([]);
  });
});

describe("the way out of an unbalanced plan", () => {
  it("says which savings share would balance it when there is room to spare", () => {
    const p = plan({
      rules: [rule({ id: "s", name: "Savings", percent: 0.2, kind: "savings" })],
      budgets: [budget("Food & groceries", 300_000)],
    });
    // 100,000 saved + 300,000 food = 400,000, so 100,000 is unassigned: saving 40% balances it.
    expect(p.leftToAssign).toBe(100_000);
    expect(p.balancingSavings).toBe(0.4);
  });
  it("says which smaller share would balance it when the plan is over", () => {
    const p = plan({
      rules: [rule({ id: "s", name: "Savings", percent: 0.3, kind: "savings" })],
      budgets: [budget("Food & groceries", 400_000)],
    });
    expect(p.leftToAssign).toBe(-50_000);
    expect(p.balancingSavings).toBe(0.2);
  });
  it("offers nothing when savings alone cannot fix it", () => {
    const p = plan({
      rules: [rule({ id: "s", name: "Savings", percent: 0.1, kind: "savings" })],
      budgets: [budget("Rent & housing", 600_000)],
    });
    // Even saving nothing leaves the plan over: there is no share to suggest.
    expect(p.balancingSavings).toBe(null);
  });
  it("offers nothing when there is no savings rule to move", () => {
    expect(plan({ budgets: [budget("Food & groceries", 100_000)] }).balancingSavings).toBe(null);
  });
});

describe("what loans commit, so a plan can't promise the same money twice", () => {
  const borrowed = (over: Partial<import("./model").Loan> = {}): import("./model").Loan => ({
    id: "l1", kind: "loan", direction: "borrowed", counterparty: "Lender", principal: 300_000,
    currency: "NGN", interestType: "none", interestValue: 0, startDate: "2026-12-01",
    frequency: "monthly", installments: 3, firstDue: "2027-01-01", category: null, note: null,
    remind: false, closed: false, ...over,
  });
  const TODAY = "2027-01-15";

  it("spreads what is left of a loan across the months it runs", () => {
    const m = committedByCategory([], [borrowed()], [], "NGN", {}, TODAY);
    // ₦300,000 over instalments due Jan, Feb and Mar: three months counting this one.
    expect(m.get("Loan repayment")).toBe(100_000);
  });
  it("puts it where the repayment will actually be recorded", () => {
    const owed = borrowed({ kind: "owe", category: "Clothing & personal care", principal: 90_000, frequency: "once", installments: 1, firstDue: "2027-03-01" });
    const m = committedByCategory([], [owed], [], "NGN", {}, TODAY);
    expect(m.get("Clothing & personal care")).toBe(30_000);
    expect(m.has("Loan repayment")).toBe(false);
  });
  it("counts nothing for a loan that is closed, settled, or someone else's to repay", () => {
    const lent = borrowed({ id: "l2", direction: "lent" });
    const shut = borrowed({ id: "l3", closed: true });
    expect(committedByCategory([], [lent, shut], [], "NGN", {}, TODAY).size).toBe(0);
  });
  it("shrinks as the loan is paid down, over the months that are left", () => {
    // ₦200,000 paid clears January and February, leaving March's ₦100,000 — which is a
    // commitment of about ₦33,000 a month between now and then, not ₦100,000 a month.
    const paid = [{ id: "p", loanId: "l1", amount: 200_000, day: "2027-01-05", note: null, txId: null }];
    expect(committedByCategory([], [borrowed()], paid, "NGN", {}, TODAY).get("Loan repayment")).toBeCloseTo(33_333, 0);
  });
});

describe("the everyday figure the forecast borrows", () => {
  it("is what a category plans beyond what its bills already commit", () => {
    const p = plan({
      budgets: [budget("Data & airtime", 95_000)],
      bills: [bill({ id: "a", name: "Internet", amount: 40_000, category: "Data & airtime" })],
    });
    // The 40,000 of bills is projected on its own due date, so only the rest is everyday.
    expect(p.everyday).toBe(55_000);
  });
  it("never lets an over-committed category become credit to spend elsewhere", () => {
    const p = plan({
      budgets: [budget("Data & airtime", 10_000), budget("Food & groceries", 100_000)],
      bills: [bill({ id: "a", name: "Internet", amount: 40_000, category: "Data & airtime" })],
    });
    // Data is 30,000 over its plan; Food's 100,000 stands rather than being reduced by it.
    expect(p.everyday).toBe(100_000);
  });
  it("leaves savings out, because the forecast counts that separately", () => {
    const p = plan({
      rules: [rule({ id: "s", name: "Savings", percent: 0.3, kind: "savings" })],
      budgets: [budget("Food & groceries", 100_000)],
    });
    expect(p.everyday).toBe(100_000);
    expect(p.savings).toBe(150_000);
  });
  it("includes a spending rule that no category covers", () => {
    const p = plan({ rules: [rule({ id: "b", name: "Buffer", percent: 0.05 })] });
    expect(p.everyday).toBe(25_000);
  });
  it("doesn't add a rule its own category already plans for", () => {
    const p = plan({
      rules: [rule({ id: "t", name: "Tithe", percent: 0.1, category: "Tithe & offerings" })],
      budgets: [budget("Tithe & offerings", 50_000)],
    });
    expect(p.everyday).toBe(50_000);
  });
});
