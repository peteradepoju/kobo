import { describe, expect, it } from "vitest";
import { splitExtra } from "./split";
import type { Rule } from "./model";

const rule = (p: Partial<Rule> & Pick<Rule, "id" | "name" | "percent">): Rule =>
  ({ kind: "spend", category: null, note: null, ...p });
const TITHE = rule({ id: "t", name: "Tithe", percent: 0.1, category: "Tithe & offerings" });
const SAVE = rule({ id: "s", name: "Savings", percent: 0.3, kind: "savings" });

const split = (over: Partial<Parameters<typeof splitExtra>[0]> = {}) =>
  splitExtra({ amount: 100_000, kind: "gift", rules: [TITHE, SAVE], ...over });

describe("what an unplanned sum owes", () => {
  it("applies the same shares the plan already uses", () => {
    const s = split();
    expect(s.lines.map(l => [l.name, l.amount])).toEqual([["Tithe", 10_000], ["Savings", 30_000]]);
    expect(s.keep).toBe(60_000);
  });
  it("leaves a gift untaxed", () => {
    const s = split({ kind: "gift", taxShare: 0.3 });
    expect(s.taxable).toBe(false);
    expect(s.tax).toBe(0);
    expect(s.keep).toBe(60_000);
  });
  it("holds tax back on money that was earned", () => {
    const s = split({ kind: "side", taxShare: 0.3 });
    expect(s.taxable).toBe(true);
    expect(s.tax).toBe(30_000);
    expect(s.keep).toBe(30_000);
  });
  it("treats a bonus as earned and a refund as your own money returning", () => {
    expect(split({ kind: "bonus", taxShare: 0.25 }).tax).toBe(25_000);
    expect(split({ kind: "refund", taxShare: 0.25 }).tax).toBe(0);
  });
  it("reckons the shares on the whole sum, not on what is left after tax", () => {
    // The tax is still income; it just isn't yours to keep. A tithe of 10% is 10% of 100,000.
    const s = split({ kind: "side", taxShare: 0.3 });
    expect(s.lines[0].amount).toBe(10_000);
  });
});

describe("a sum too small to make a fuss about", () => {
  it("leaves a small gift alone", () => {
    const s = split({ amount: 4_000, smallGift: 5_000 });
    expect(s.small).toBe(true);
    expect(s.lines).toEqual([]);
    expect(s.keep).toBe(4_000);
  });
  it("splits one that is over the limit", () => {
    const s = split({ amount: 6_000, smallGift: 5_000 });
    expect(s.small).toBe(false);
    expect(s.keep).toBe(3_600);
  });
  it("splits exactly at the limit downwards, so the limit means 'up to and including'", () => {
    expect(split({ amount: 5_000, smallGift: 5_000 }).small).toBe(true);
  });
  it("never lets earned money slip through as small: tax is owed whatever the size", () => {
    const s = split({ amount: 1_000, kind: "side", taxShare: 0.3, smallGift: 5_000 });
    expect(s.small).toBe(false);
    expect(s.tax).toBe(300);
  });
  it("does nothing with no limit set", () => {
    expect(split({ amount: 500 }).small).toBe(false);
  });
});

describe("the awkward cases", () => {
  it("says so when the rules promise more than arrived, rather than quietly scaling them", () => {
    const greedy = [rule({ id: "a", name: "A", percent: 0.6 }), rule({ id: "b", name: "B", percent: 0.7 })];
    const s = split({ rules: greedy });
    expect(s.overPromised).toBe(true);
    expect(s.promised).toBe(130_000);
    expect(s.keep).toBe(-30_000);
  });
  it("counts tax towards that, since it is owed before anything else", () => {
    const s = split({ kind: "side", taxShare: 0.7, rules: [TITHE, SAVE] });
    expect(s.promised).toBe(110_000);
    expect(s.overPromised).toBe(true);
  });
  it("handles nothing arriving", () => {
    const s = split({ amount: 0 });
    expect(s.keep).toBe(0);
    expect(s.lines).toEqual([]);
  });
  it("ignores a rule set to nothing", () => {
    const s = split({ rules: [TITHE, rule({ id: "z", name: "Dormant", percent: 0 })] });
    expect(s.lines.map(l => l.name)).toEqual(["Tithe"]);
  });
  it("can be narrowed to some rules only, for a sum that shouldn't answer to all of them", () => {
    const s = split({ only: ["t"] });
    expect(s.lines.map(l => l.name)).toEqual(["Tithe"]);
    expect(s.keep).toBe(90_000);
  });
  it("keeps the kinds apart, so the page knows what to do with each", () => {
    const s = split();
    expect(s.lines.find(l => l.name === "Savings")!.kind).toBe("savings");
    expect(s.lines.find(l => l.name === "Tithe")!.category).toBe("Tithe & offerings");
  });
});
