import { beforeEach, describe, expect, it } from "vitest";
import { _reset, all } from "./store";
import { addTransaction } from "./actions";
import { commitRows, guessMapping, mappingLooksUsable, parseCsv, readDate, readMoney, readRows } from "./import-csv";

beforeEach(() => _reset());

describe("splitting the file", () => {
  it("keeps commas and quotes that are inside a cell", () => {
    expect(parseCsv('Date,Narration\n01/02/2026,"POS, Shoprite ""Ikeja"""')).toEqual([
      ["Date", "Narration"], ["01/02/2026", 'POS, Shoprite "Ikeja"'],
    ]);
  });
  it("reads Windows line endings and ignores blank lines", () => {
    expect(parseCsv("a,b\r\n1,2\r\n\r\n3,4\r\n")).toEqual([["a", "b"], ["1", "2"], ["3", "4"]]);
  });
});

describe("guessing which column is which", () => {
  it("finds a debit and credit statement", () => {
    const m = guessMapping(["Trans Date", "Narration", "Debit", "Credit", "Balance"]);
    expect(m).toMatchObject({ date: 0, note: 1, debit: 2, credit: 3, balance: 4, amount: -1 });
    expect(mappingLooksUsable(m)).toBe(true);
  });
  it("finds a single signed amount column", () => {
    const m = guessMapping(["Value Date", "Description", "Amount"]);
    expect(m).toMatchObject({ date: 0, note: 1, amount: 2, debit: -1, credit: -1 });
  });
  it("says so when there's nothing it can use", () => {
    expect(mappingLooksUsable(guessMapping(["Column A", "Column B"]))).toBe(false);
  });
});

describe("reading a statement's dates", () => {
  it("takes ISO as it is", () => {
    expect(readDate("2026-03-05")).toBe("2026-03-05");
  });
  it("reads day-first and month-first as told", () => {
    expect(readDate("05/03/2026", true)).toBe("2026-03-05");
    expect(readDate("05/03/2026", false)).toBe("2026-05-03");
  });
  it("works out the order anyway when one number can only be a day", () => {
    expect(readDate("25/03/2026", false)).toBe("2026-03-25");
  });
  it("reads a two-digit year and a named month", () => {
    expect(readDate("05/03/26")).toBe("2026-03-05");
    expect(readDate("12-Jan-2026")).toBe("2026-01-12");
  });
  it("gives nothing back rather than a wrong date", () => {
    expect(readDate("")).toBe(null);
    expect(readDate("not a date")).toBe(null);
  });
});

describe("reading a statement's amounts", () => {
  it("strips the grouping and the currency", () => {
    expect(readMoney("1,250.00")).toBe(1250);
    expect(readMoney("₦ 1,250")).toBe(1250);
    expect(readMoney("1250.50 NGN")).toBe(1250.5);
  });
  it("treats brackets and a minus as money out", () => {
    expect(readMoney("(500)")).toBe(-500);
    expect(readMoney("-500")).toBe(-500);
  });
  it("gives nothing for an empty or dashed cell", () => {
    expect(readMoney("")).toBe(null);
    expect(readMoney("-")).toBe(null);
    expect(readMoney("0.00")).toBe(null);
  });
});

describe("turning rows into entries", () => {
  const debitCredit = parseCsv([
    "Trans Date,Narration,Debit,Credit",
    "05/03/2026,POS PURCHASE SHOPRITE,12500.00,",
    "06/03/2026,SALARY MARCH,,450000.00",
    "not a date,BROKEN ROW,100,",
    "07/03/2026,NO AMOUNT HERE,,",
  ].join("\n"));

  it("sorts money out from money in", () => {
    const rows = readRows(debitCredit, guessMapping(debitCredit[0]));
    expect(rows[0]).toMatchObject({ day: "2026-03-05", amount: 12500, kind: "expense", note: "POS PURCHASE SHOPRITE" });
    expect(rows[1]).toMatchObject({ day: "2026-03-06", amount: 450000, kind: "income" });
  });
  it("keeps the rows it couldn't read, and says what was wrong", () => {
    const rows = readRows(debitCredit, guessMapping(debitCredit[0]));
    expect(rows[2].problem).toMatch(/date/i);
    expect(rows[3].problem).toMatch(/amount/i);
  });
  it("uses the sign in a single amount column, whichever way round the bank writes it", () => {
    const csv = parseCsv("Date,Description,Amount\n2026-03-05,FUEL,-8000\n2026-03-06,REFUND,2000");
    const m = { ...guessMapping(csv[0]), positiveIsIncome: true };
    const rows = readRows(csv, m);
    expect(rows.map(r => r.kind)).toEqual(["expense", "income"]);
    const flipped = readRows(csv, { ...m, positiveIsIncome: false });
    expect(flipped.map(r => r.kind)).toEqual(["income", "expense"]);
  });
  it("flags a row that is already in Kobo", () => {
    addTransaction({ kind: "expense", amount: 12500, day: "2026-03-05", note: "POS PURCHASE SHOPRITE", category: "Food & groceries" });
    const rows = readRows(debitCredit, guessMapping(debitCredit[0]));
    expect(rows[0].duplicateOf).toBeTruthy();
    expect(rows[1].duplicateOf).toBeUndefined();
  });
  it("saves only the rows worth saving", () => {
    const rows = readRows(debitCredit, guessMapping(debitCredit[0]));
    const n = commitRows(rows, { currency: "NGN", method: "transfer" });
    expect(n).toBe(2);
    expect(all("transactions")).toHaveLength(2);
    expect(all("transactions").find(t => t.kind === "income")!.method).toBe(null);
  });
});
