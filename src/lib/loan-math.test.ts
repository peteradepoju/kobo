import { describe, expect, it } from "vitest";
import { dueDates, interestOf, loanState, termMonths } from "./loan-math";
import type { Terms } from "./loan-math";

const loan = (p: Partial<Terms> = {}): Terms => ({
  principal: 100_000, interestType: "none", interestValue: 0, startDate: "2026-01-10",
  frequency: "monthly", installments: 4, firstDue: null, ...p,
});

describe("due dates", () => {
  it("counts monthly from the month after the money came in, when no first date is given", () => {
    expect(dueDates(loan())).toEqual(["2026-02-10", "2026-03-10", "2026-04-10", "2026-05-10"]);
  });
  it("shortens a date for February but goes back to the 31st afterwards", () => {
    expect(dueDates(loan({ startDate: "2026-01-31", installments: 3 }))).toEqual(["2026-02-28", "2026-03-31", "2026-04-30"]);
  });
  it("counts weeks a week at a time", () => {
    expect(dueDates(loan({ frequency: "weekly", installments: 3 }))).toEqual(["2026-01-17", "2026-01-24", "2026-01-31"]);
  });
  it("gives one date for a loan paid all at once", () => {
    expect(dueDates(loan({ frequency: "once", firstDue: "2026-06-01" }))).toEqual(["2026-06-01"]);
  });
  it("gives money owed its pay-by date, or an empty one when there isn't a date yet", () => {
    expect(dueDates(loan({ kind: "owe", firstDue: "2026-02-01" }))).toEqual(["2026-02-01"]);
    expect(dueDates(loan({ kind: "owe", firstDue: null }))).toEqual([""]);
  });
});

describe("interest", () => {
  it("charges a monthly rate over the months the loan actually runs", () => {
    const t = loan({ interestType: "monthlyPercent", interestValue: 5, installments: 4 });
    expect(termMonths(t)).toBe(4);
    expect(interestOf(t)).toBe(20_000);
  });
  it("charges a flat rate once, however long the loan runs", () => {
    expect(interestOf(loan({ interestType: "totalPercent", interestValue: 10 }))).toBe(10_000);
  });
  it("takes a fixed amount as given", () => {
    expect(interestOf(loan({ interestType: "amount", interestValue: 7_500 }))).toBe(7_500);
  });
  it("never charges interest on money owed that isn't a loan", () => {
    expect(interestOf(loan({ kind: "owe", interestType: "monthlyPercent", interestValue: 5 }))).toBe(0);
  });
});

describe("where a loan stands", () => {
  it("splits the total evenly and puts the rounding on the last instalment", () => {
    const st = loanState(loan({ principal: 100_000, interestType: "amount", interestValue: 1, installments: 3 }), 0, "2026-01-11");
    expect(st.total).toBe(100_001);
    expect(st.schedule.map(r => r.amount)).toEqual([33333.67, 33333.67, 33333.66]);
    expect(st.schedule.reduce((a, r) => a + r.amount, 0)).toBeCloseTo(100_001, 2);
  });
  it("fills instalments in order from what has been paid", () => {
    const st = loanState(loan({ installments: 4 }), 60_000, "2026-01-11");
    expect(st.schedule.map(r => r.status)).toEqual(["paid", "paid", "part", "due"]);
    expect(st.remaining).toBe(40_000);
    expect(st.next?.due).toBe("2026-04-10");
  });
  it("calls an unpaid instalment overdue once its date has passed", () => {
    const st = loanState(loan(), 0, "2026-03-01");
    expect(st.overdue).toBe(true);
    expect(st.schedule[0].status).toBe("overdue");
    // The second one isn't late yet, so it stays merely due.
    expect(st.schedule[1].status).toBe("due");
  });
  it("still counts part-paid money owed as overdue after its pay-by date", () => {
    const owed = loan({ kind: "owe", principal: 50_000, firstDue: "2026-02-01" });
    expect(loanState(owed, 10_000, "2026-03-01").overdue).toBe(true);
    // A part-paid loan instalment, by contrast, reads as "part".
    expect(loanState(loan({ installments: 1 }), 10_000, "2026-03-01").schedule[0].status).toBe("part");
  });
  it("is done once it is paid off, to the kobo", () => {
    const st = loanState(loan({ principal: 1000, installments: 2 }), 1000, "2026-05-11");
    expect(st.done).toBe(true);
    expect(st.next).toBe(null);
    expect(st.remaining).toBe(0);
  });
  it("doesn't go negative when you overpay", () => {
    const st = loanState(loan({ principal: 1000 }), 5000, "2026-01-11");
    expect(st.remaining).toBe(0);
    expect(st.done).toBe(true);
  });
});
