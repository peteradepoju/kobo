import { beforeEach, describe, expect, it } from "vitest";
import { _reset } from "./store";
import { addBill, addLoan, payBill, payLoan } from "./actions";
import { buildFeed } from "./feed";

beforeEach(() => _reset());

describe("the plan feed Cadence reads", () => {
  it("lists an unpaid bill, with the amount in the title", () => {
    addBill({ name: "DStv", amount: 24_500, every: "month", start: "2026-03-01", category: "Cable TV & subscriptions" });
    const items = buildFeed(60, "2026-03-05");
    expect(items.map(i => i.due)).toEqual(["2026-03-01", "2026-04-01", "2026-05-01"]); // the missed one, then the next two inside the window
    expect(items[0]).toMatchObject({ due: "2026-03-01", kind: "payment", project: "Money", priority: 1 });
    expect(items[0].title).toBe("Pay DStv ₦24,500");
  });
  it("drops a date once it's marked paid", () => {
    const bill = addBill({ name: "DStv", amount: 24_500, every: "month", start: "2026-03-01" });
    payBill(bill, "2026-03-01");
    const items = buildFeed(60, "2026-03-05");
    expect(items.some(i => i.due === "2026-03-01")).toBe(false);
  });
  it("lists the repayments still owed on a borrowed loan", () => {
    addLoan({ direction: "borrowed", counterparty: "FairMoney", principal: 100_000, frequency: "monthly", installments: 2, firstDue: "2026-04-01" });
    const items = buildFeed(60, "2026-03-05");
    expect(items.map(i => i.due)).toEqual(["2026-04-01", "2026-05-01"]);
    expect(items[0].title).toContain("FairMoney ₦50,000");
  });
  it("leaves out money you lent, which is theirs to pay, not yours", () => {
    addLoan({ direction: "lent", counterparty: "Chidi", principal: 40_000, frequency: "once", firstDue: "2026-04-01" });
    expect(buildFeed(60, "2026-03-05")).toEqual([]);
  });
  it("shrinks the repayment asked for as payments come in", () => {
    const loan = addLoan({ direction: "borrowed", counterparty: "Carbon", principal: 100_000, frequency: "monthly", installments: 2, firstDue: "2026-04-01" });
    payLoan(loan, 30_000, { day: "2026-03-05", toBudget: false });
    const items = buildFeed(60, "2026-03-05");
    expect(items[0].title).toContain("₦20,000");
  });
  it("says nothing at all when nothing is owed", () => {
    expect(buildFeed(60, "2026-03-05")).toEqual([]);
  });
  it("keeps the whole list in date order", () => {
    addBill({ name: "Rent", amount: 500_000, every: "year", start: "2026-06-01" });
    addBill({ name: "Data", amount: 20_000, every: "month", start: "2026-03-20" });
    const dues = buildFeed(120, "2026-03-05").map(i => i.due);
    expect([...dues]).toEqual([...dues].sort());
  });
});
