import { beforeEach, describe, expect, it, vi } from "vitest";
import { _reset, setSettings } from "./store";
import { addCategory } from "./actions";
import { summarize } from "./compute";
import * as gemini from "./gemini";
import { aiReady, monthWriteup, readReceipt, understand, understandMany } from "./ai";

// The AI layer is tested by standing in for the one call that reaches Google, so these tests
// check what Kobo asks for, and — more importantly — what it does with a reply that is wrong.

const spyGenerate = (text: string) => vi.spyOn(gemini, "generate").mockResolvedValue(text);

beforeEach(() => {
  _reset();
  vi.restoreAllMocks();
  setSettings({ geminiKey: "AIzaSyA-1234567890abcdefghijklmnop", base: "NGN" });
});

describe("whether AI is available at all", () => {
  it("is off until a key is saved", () => {
    _reset();
    expect(aiReady()).toBe(false);
  });
  it("is on once there is one", () => {
    expect(aiReady()).toBe(true);
  });
  it("refuses to call Google with no key rather than failing at the far end", async () => {
    _reset();
    await expect(understand("fuel 15k")).rejects.toMatchObject({ reason: "key" });
    await expect(readReceipt(new Blob([]))).rejects.toMatchObject({ reason: "key" });
  });
});

describe("reading a receipt", () => {
  it("fills in a draft from what the photo showed", async () => {
    const gen = spyGenerate('{"kind":"expense","amount":12500,"currency":"NGN","category":"Food & groceries","method":"pos","day":"2026-11-20","note":"Shoprite"}');
    const draft = await readReceipt(new Blob([new Uint8Array([1])], { type: "image/jpeg" }));
    expect(draft).toEqual({ kind: "expense", amount: 12500, currency: "NGN", category: "Food & groceries", method: "pos", day: "2026-11-20", note: "Shoprite" });
    // The photo goes with the prompt, and the categories it may use are spelled out.
    const call = gen.mock.calls[0][0];
    expect(call.parts.some(p => p.inlineData)).toBe(true);
    expect(call.system).toContain("Food & groceries");
    expect(call.json).toBe(true);
  });
  it("leaves a field empty rather than keeping a made-up one", async () => {
    spyGenerate('{"kind":"expense","amount":5000,"category":"Yacht maintenance","method":"bitcoin","day":"last tuesday","note":""}');
    const draft = await readReceipt(new Blob([]));
    expect(draft.category).toBe(null);   // not one of your categories
    expect(draft.method).toBe(null);     // not a way of paying
    expect(draft.day).toBe(null);        // not a date
    expect(draft.note).toBe(null);
    expect(draft.amount).toBe(5000);
  });
  it("accepts one of your own categories", async () => {
    addCategory("expense", "Tailoring", "🧵");
    spyGenerate('{"kind":"expense","amount":8000,"category":"Tailoring"}');
    expect((await readReceipt(new Blob([]))).category).toBe("Tailoring");
  });
  it("throws out an amount that isn't a positive number", async () => {
    for (const bad of ["null", '"lots"', "-500", "0"]) {
      spyGenerate(`{"kind":"expense","amount":${bad}}`);
      expect((await readReceipt(new Blob([]))).amount).toBe(null);
    }
  });
  it("rounds to the kobo instead of carrying a long decimal", async () => {
    spyGenerate('{"kind":"expense","amount":1234.5678}');
    expect((await readReceipt(new Blob([]))).amount).toBe(1234.57);
  });
  it("keeps a currency only if it looks like a currency code", async () => {
    spyGenerate('{"kind":"expense","amount":100,"currency":"dollars"}');
    expect((await readReceipt(new Blob([]))).currency).toBeUndefined();
    spyGenerate('{"kind":"expense","amount":100,"currency":"USD"}');
    expect((await readReceipt(new Blob([]))).currency).toBe("USD");
  });
});

describe("making sense of a typed line", () => {
  it("turns a sentence into a draft", async () => {
    const gen = spyGenerate('{"kind":"expense","amount":20000,"category":"Giving & family support","day":"2026-11-10","note":"Mum\'s hospital bill"}');
    const draft = await understand("sent 20k to mum's hospital bill last tuesday");
    expect(draft).toMatchObject({ amount: 20000, category: "Giving & family support", note: "Mum's hospital bill" });
    expect(gen.mock.calls[0][0].parts[0].text).toContain("sent 20k");
  });
  it("can come back as money in", async () => {
    spyGenerate('{"kind":"income","amount":450000,"category":"Salary"}');
    expect((await understand("salary came in")).kind).toBe("income");
    // Income categories are checked against the income list, not the expense one.
    spyGenerate('{"kind":"income","amount":1000,"category":"Food & groceries"}');
    expect((await understand("x")).category).toBe(null);
  });
  it("reads several lines in one go, in order", async () => {
    spyGenerate('[{"kind":"expense","amount":15000,"category":"Fuel (car)"},{"kind":"income","amount":450000,"category":"Salary"}]');
    const rows = await understandMany(["fuel 15k", "salary 450k"]);
    expect(rows).toHaveLength(2);
    expect(rows[0].amount).toBe(15000);
    expect(rows[1].kind).toBe("income");
  });
  it("doesn't fall over when the model sends back something that isn't a list", async () => {
    spyGenerate('{"kind":"expense","amount":1}');
    expect(await understandMany(["one line"])).toEqual([]);
  });
});

describe("writing up a month", () => {
  it("sends the figures and not the entries", async () => {
    const gen = spyGenerate("Spending was steady.");
    const now = summarize("2026-11", [], [], [], "NGN", {});
    const prev = summarize("2026-10", [], [], [], "NGN", {});
    const out = await monthWriteup(now, prev);
    expect(out).toBe("Spending was steady.");
    const sent = gen.mock.calls[0][0].parts[0].text ?? "";
    expect(sent).toContain("Money in:");
    expect(sent).toContain("November 2026");
    // No note, counterparty or individual entry should be in there.
    expect(sent).not.toMatch(/note|counterparty/i);
    expect(gen.mock.calls[0][0].system).toContain("Never invent a number");
  });
  it("passes a problem back instead of inventing a write-up", async () => {
    vi.spyOn(gemini, "generate").mockRejectedValue(new gemini.AiError("quota"));
    const m = summarize("2026-11", [], [], [], "NGN", {});
    await expect(monthWriteup(m, m)).rejects.toMatchObject({ reason: "quota" });
  });
});
