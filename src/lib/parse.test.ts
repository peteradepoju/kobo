import { beforeEach, describe, expect, it } from "vitest";
import { _reset } from "./store";
import { parseLine, parseLines } from "./parse";

const NOW = "2026-03-10";
beforeEach(() => _reset());

describe("typing an entry the way you'd say it", () => {
  it("pulls out the amount, including k and m", () => {
    expect(parseLine("fuel 15k", NOW)).toMatchObject({ amount: 15000, kind: "expense", category: "Fuel (car)" });
    expect(parseLine("rent 1.2m", NOW).amount).toBe(1_200_000);
    expect(parseLine("₦2,500 transport", NOW).amount).toBe(2500);
  });
  it("knows yesterday from today", () => {
    expect(parseLine("fuel 15k yesterday", NOW).day).toBe("2026-03-09");
    expect(parseLine("fuel 15k", NOW).day).toBe(NOW);
    expect(parseLine("data 5k 3 days ago", NOW).day).toBe("2026-03-07");
    expect(parseLine("nepa 20k on 05/03", NOW).day).toBe("2026-03-05");
  });
  it("tells money in from money out", () => {
    expect(parseLine("salary 450k", NOW)).toMatchObject({ kind: "income", category: "Salary" });
    expect(parseLine("received 20k gift", NOW).kind).toBe("income");
    expect(parseLine("spent 20k on food", NOW).kind).toBe("expense");
  });
  it("picks up how it was paid", () => {
    expect(parseLine("suya 3k cash", NOW).method).toBe("cash");
    expect(parseLine("bought data 5k opay", NOW).method).toBe("wallet");
    expect(parseLine("shoprite 12k pos", NOW).method).toBe("pos");
  });
  it("maps the words people actually use onto categories", () => {
    expect(parseLine("nepa 20k", NOW).category).toBe("Electricity");
    expect(parseLine("mtn airtime 2k", NOW).category).toBe("Data & airtime");
    expect(parseLine("bolt 3500", NOW).category).toBe("Transport");
    expect(parseLine("tithe 45k", NOW).category).toBe("Tithe & offerings");
  });
  it("leaves what's left as the note, without the filler words", () => {
    const p = parseLine("paid 12k for the plumber yesterday cash", NOW);
    expect(p.note).toBe("plumber");
    expect(p.amount).toBe(12000);
  });
  it("asks for nothing it can't see: no amount means no amount", () => {
    expect(parseLine("fuel", NOW).amount).toBe(null);
  });
  it("says what it recognised, so the sheet can show it back", () => {
    const p = parseLine("fuel 15k yesterday cash", NOW);
    expect(p.matched).toMatchObject({ amount: "15k", day: "yesterday", method: "cash" });
  });
  it("reads several pasted lines as several entries", () => {
    const rows = parseLines("fuel 15k\n\nsalary 450k\ndata 5k cash", NOW);
    expect(rows).toHaveLength(3);
    expect(rows.map(r => r.amount)).toEqual([15000, 450000, 5000]);
    expect(rows[1].kind).toBe("income");
  });
});
