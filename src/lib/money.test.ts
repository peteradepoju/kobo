import { describe, expect, it } from "vitest";
import { convert, money, parseAmount, withCommas } from "./money";
import { perNaira } from "./rates";

describe("reading an amount the way people type it", () => {
  it("takes plain numbers, commas and the naira sign", () => {
    expect(parseAmount("1500")).toBe(1500);
    expect(parseAmount("1,500")).toBe(1500);
    expect(parseAmount("₦1,500.50")).toBe(1500.5);
    expect(parseAmount(" 750 naira ")).toBe(750);
  });
  it("takes k, m and b the way they're said", () => {
    expect(parseAmount("5k")).toBe(5000);
    expect(parseAmount("2.5m")).toBe(2_500_000);
    expect(parseAmount("1b")).toBe(1_000_000_000);
  });
  it("refuses what isn't an amount", () => {
    for (const bad of ["", "abc", "-500", "0", "5k5", "1.2.3"]) expect(parseAmount(bad)).toBe(null);
  });
  it("rounds to the kobo rather than carrying fractions of one", () => {
    expect(parseAmount("10.005")).toBe(10.01);
  });
});

describe("writing an amount", () => {
  it("uses the naira sign and no decimals for whole amounts", () => {
    expect(money(1500)).toBe("₦1,500");
    expect(money(1500.5)).toBe("₦1,500.50");
  });
  it("shortens big amounts only when asked", () => {
    expect(money(1_500_000, "NGN", { compact: true })).toBe("₦1.5M");
    expect(money(1_500_000)).toBe("₦1,500,000");
  });
  it("marks money in with a plus when asked", () => {
    expect(money(500, "NGN", { sign: true })).toBe("+₦500");
    expect(money(-500, "NGN", { sign: true })).toBe("-₦500");
  });
  it("says so plainly when there's no number to show", () => {
    expect(money(NaN)).toBe("—");
  });
  it("groups digits while you type", () => {
    expect(withCommas("12500")).toBe("12,500");
    expect(withCommas("12500.5")).toBe("12,500.5");
    expect(withCommas("5k")).toBe("5k");
  });
});

describe("converting between currencies", () => {
  const rates = { USD: 1500, GBP: 1900 };
  it("leaves the main currency alone", () => {
    expect(convert(100, "NGN", "NGN", rates)).toBe(100);
  });
  it("converts into naira at the rate given", () => {
    expect(convert(100, "USD", "NGN", rates)).toBe(150_000);
  });
  it("converts between two other currencies through naira", () => {
    expect(convert(1900, "GBP", "USD", rates)).toBeCloseTo(2406.67, 2);
  });
  it("says it can't rather than guessing, when a rate is missing", () => {
    expect(convert(100, "KES", "NGN", rates)).toBe(null);
    expect(convert(100, "NGN", "KES", rates)).toBe(null);
  });
});

describe("the daily rates feed", () => {
  it("turns units-per-naira into naira-per-unit", () => {
    expect(perNaira({ USD: 0.000658, NGN: 1 })).toEqual({ USD: 1519.76 });
  });
  it("drops anything that isn't a usable rate", () => {
    expect(perNaira({ USD: 0, EUR: -1 })).toEqual({});
  });
});
