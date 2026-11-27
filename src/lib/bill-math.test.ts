import { describe, expect, it } from "vitest";
import { dueAt, duesBetween, missed, monthlyCost, nextDue } from "./bill-math";
import type { Bill } from "./model";

const bill = (p: Partial<Bill> = {}): Bill => ({
  id: "b1", name: "Rent", amount: 500_000, currency: "NGN", category: "Rent & housing", method: "transfer",
  every: "month", start: "2026-01-05", until: null, paid: [], remind: true, remindDays: 2, note: null, archived: false, ...p,
});

describe("when a bill falls due", () => {
  it("steps a month at a time from the first one", () => {
    expect(dueAt(bill(), 0)).toBe("2026-01-05");
    expect(dueAt(bill(), 3)).toBe("2026-04-05");
  });
  it("keeps a 31st inside shorter months", () => {
    expect(dueAt(bill({ start: "2026-01-31" }), 1)).toBe("2026-02-28");
  });
  it("handles weeks, quarters and years", () => {
    expect(dueAt(bill({ every: "week" }), 2)).toBe("2026-01-19");
    expect(dueAt(bill({ every: "quarter" }), 2)).toBe("2026-07-05");
    expect(dueAt(bill({ every: "year" }), 1)).toBe("2027-01-05");
  });
  it("gives a one-off exactly one date", () => {
    expect(duesBetween(bill({ every: "once" }), "2026-01-01", "2027-01-01")).toEqual(["2026-01-05"]);
  });
  it("stops at the bill's end date", () => {
    expect(duesBetween(bill({ until: "2026-03-10" }), "2026-01-01", "2026-12-31")).toEqual(["2026-01-05", "2026-02-05", "2026-03-05"]);
  });
});

describe("what a bill is waiting for", () => {
  it("asks for the oldest unpaid date, so a missed month keeps showing", () => {
    expect(nextDue(bill(), "2026-03-20")).toEqual({ due: "2026-01-05", overdue: true });
  });
  it("moves on once a date is marked paid", () => {
    const b = bill({ paid: [{ due: "2026-01-05", txId: null }, { due: "2026-02-05", txId: null }] });
    expect(nextDue(b, "2026-02-20")).toEqual({ due: "2026-03-05", overdue: false });
  });
  it("lists every date that slipped", () => {
    expect(missed(bill({ paid: [{ due: "2026-02-05", txId: null }] }), "2026-03-20")).toEqual(["2026-01-05", "2026-03-05"]);
  });
  it("has nothing left to ask for once a one-off is paid", () => {
    expect(nextDue(bill({ every: "once", paid: [{ due: "2026-01-05", txId: null }] }), "2026-02-01")).toBe(null);
  });
  it("runs out when the end date has passed", () => {
    expect(nextDue(bill({ until: "2026-01-04" }), "2026-02-01")).toBe(null);
  });
});

describe("what bills cost a month", () => {
  it("spreads weekly, quarterly and yearly bills across the month", () => {
    expect(monthlyCost(bill({ every: "month", amount: 1200 }))).toBe(1200);
    expect(monthlyCost(bill({ every: "quarter", amount: 1200 }))).toBe(400);
    expect(monthlyCost(bill({ every: "year", amount: 1200 }))).toBe(100);
    expect(monthlyCost(bill({ every: "week", amount: 1000 }))).toBeCloseTo(4333.33, 2);
  });
  it("leaves a one-off out of the monthly figure", () => {
    expect(monthlyCost(bill({ every: "once", amount: 1200 }))).toBe(0);
  });
});
