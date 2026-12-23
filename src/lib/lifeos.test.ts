import { describe, expect, it } from "vitest";
import { parseRef, summarise } from "./lifeos";
import type { FeedItem } from "./feed";

const item = (p: Partial<FeedItem> & { id: string; due: string }): FeedItem => ({
  title: "Pay something", kind: "payment", project: "Money", url: "", ...p,
});

const REF = "2026-12-23";

describe("what Kobo tells Life OS", () => {
  it("leads with what has been missed, because that is the thing that matters", () => {
    const s = summarise([
      item({ id: "bill:a:2026-12-01", due: "2026-12-01" }),
      item({ id: "bill:b:2026-12-23", due: "2026-12-23" }),
      item({ id: "bill:c:2026-12-26", due: "2026-12-26" }),
      item({ id: "bill:d:2027-02-01", due: "2027-02-01" }),
    ], REF);
    expect(s.headline).toBe("1 payment missed");
    expect(s.counts).toEqual({ missed: 1, "due today": 1, "this week": 1, "coming up": 4 });
    expect(s.things[0].status).toBe("missed");
  });

  it("says what is due today when nothing is missed", () => {
    expect(summarise([item({ id: "bill:b:2026-12-23", due: "2026-12-23" })], REF).headline).toBe("1 to pay today");
  });

  it("and says nothing is due when nothing is", () => {
    expect(summarise([], REF).headline).toBe("nothing due");
    expect(summarise([item({ id: "bill:d:2027-03-01", due: "2027-03-01" })], REF).headline).toBe("nothing due");
  });

  it("sends the soonest twenty, in order", () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      item({ id: `bill:x${i}:2027-01-01`, due: `2027-01-${String((i % 28) + 1).padStart(2, "0")}` }));
    const s = summarise(many, REF);
    expect(s.things).toHaveLength(20);
    expect(s.things[0].when! <= s.things[1].when!).toBe(true);
  });
});

describe("what a request points at", () => {
  it("reads a bill or a loan instalment out of its id", () => {
    expect(parseRef("bill:ab12:2026-12-01")).toEqual({ kind: "bill", id: "ab12", due: "2026-12-01" });
    expect(parseRef("loan:xy:2026-11-30")).toEqual({ kind: "loan", id: "xy", due: "2026-11-30" });
  });

  it("refuses a bill with no due date rather than guessing one", () => {
    expect(parseRef("bill:ab12")).toBeNull();
    expect(parseRef("bill:ab12:soon")).toBeNull();
  });

  it("takes anything else as a transaction", () => {
    expect(parseRef("tx_993")).toEqual({ kind: "tx", id: "tx_993" });
    expect(parseRef("")).toBeNull();
    expect(parseRef(undefined)).toBeNull();
  });
});
