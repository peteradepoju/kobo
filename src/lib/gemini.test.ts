import { describe, expect, it, vi } from "vitest";
import { AiError, checkKey, filePart, generate, looksLikeKey, readJson } from "./gemini";

/** A stand-in for fetch that records what it was given and answers with what you say. */
function fakeFetch(answer: { status?: number; body?: unknown; throws?: boolean }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    if (answer.throws) throw new TypeError("network down");
    const text = JSON.stringify(answer.body ?? {});
    return {
      ok: (answer.status ?? 200) < 400,
      status: answer.status ?? 200,
      json: async () => JSON.parse(text),
      text: async () => text,
    } as unknown as Response;
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

const reply = (text: string) => ({ candidates: [{ content: { parts: [{ text }] } }] });

describe("recognising a key before Google is asked", () => {
  it("accepts a whole key, whatever prefix Google is using this year", () => {
    expect(looksLikeKey("AIzaSyA-1234567890abcdefghijklmnop")).toBe(true);
    expect(looksLikeKey("AQ.Ab8RN6K9xYzAbCdEfGhIjKlMnOpQrStUv")).toBe(true);
  });
  it("catches the usual paste mistakes", () => {
    for (const bad of ["", "   ", "my key is AIzaSy123", "AIza", "key with spaces in it"]) expect(looksLikeKey(bad)).toBe(false);
  });
});

describe("checking a key with Google", () => {
  it("says yes when Google answers", async () => {
    const f = fakeFetch({ status: 200, body: { models: [] } });
    expect(await checkKey("AIzaSyA-1234567890abcdefghijklmnop", f.fn)).toEqual({ ok: true });
    expect(f.calls[0].url).toContain("/models");
    expect((f.calls[0].init.headers as Record<string, string>)["x-goog-api-key"]).toBe("AIzaSyA-1234567890abcdefghijklmnop");
  });
  it("doesn't bother Google with something that isn't a key", async () => {
    const f = fakeFetch({ status: 200 });
    expect(await checkKey("nope", f.fn)).toEqual({ ok: false, reason: "format" });
    expect(f.calls).toHaveLength(0);
  });
  it("reads Google's real answer for a key that isn't valid", async () => {
    // What generativelanguage.googleapis.com actually returns for a bad key: 400, not 401.
    const body = { error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" } };
    expect(await checkKey("AIzaSyA-1234567890abcdefghijklmnop", fakeFetch({ status: 400, body }).fn)).toEqual({ ok: false, reason: "invalid" });
  });
  it("tells a switched-off API apart from a wrong key", async () => {
    const body = { error: { code: 403, message: "Generative Language API has not been used in project 123 before or it is disabled.", status: "PERMISSION_DENIED" } };
    expect(await checkKey("AIzaSyA-1234567890abcdefghijklmnop", fakeFetch({ status: 403, body }).fn)).toEqual({ ok: false, reason: "not_enabled" });
  });
  it("tells a used-up allowance apart from a wrong key", async () => {
    expect(await checkKey("AIzaSyA-1234567890abcdefghijklmnop", fakeFetch({ status: 429 }).fn)).toEqual({ ok: false, reason: "quota" });
  });
  it("says it couldn't reach Google rather than blaming the key", async () => {
    expect(await checkKey("AIzaSyA-1234567890abcdefghijklmnop", fakeFetch({ throws: true }).fn)).toEqual({ ok: false, reason: "network" });
  });
});

describe("asking Gemini", () => {
  const key = "AIzaSyA-1234567890abcdefghijklmnop";

  it("sends the key in the header and the prompt in the body", async () => {
    const f = fakeFetch({ body: reply("Hello") });
    const out = await generate({ key, parts: [{ text: "Hi" }], system: "Be brief", fetcher: f.fn });
    expect(out).toBe("Hello");
    const { url, init } = f.calls[0];
    expect(url).toContain("gemini-flash-latest:generateContent");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe(key);
    const body = JSON.parse(String(init.body));
    expect(body.contents[0].parts[0].text).toBe("Hi");
    expect(body.systemInstruction.parts[0].text).toBe("Be brief");
    // The key must never travel in the URL, where it would end up in logs.
    expect(url).not.toContain(key);
  });
  it("asks for JSON back when the answer has to be parsed", async () => {
    const f = fakeFetch({ body: reply("{}") });
    await generate({ key, parts: [{ text: "x" }], json: true, fetcher: f.fn });
    const body = JSON.parse(String(f.calls[0].init.body));
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.temperature).toBe(0);
  });
  it("uses the model you chose", async () => {
    const f = fakeFetch({ body: reply("ok") });
    await generate({ key, model: "gemini-flash-lite-latest", parts: [{ text: "x" }], fetcher: f.fn });
    expect(f.calls[0].url).toContain("gemini-flash-lite-latest");
  });
  it("refuses to ask at all without a key", async () => {
    await expect(generate({ key: "  ", parts: [{ text: "x" }] })).rejects.toMatchObject({ reason: "key" });
  });
  it("separates a minute's limit from a day's, because one is worth waiting out", async () => {
    await expect(generate({ key, parts: [{ text: "x" }], fetcher: fakeFetch({ status: 429, body: { error: { message: "Quota exceeded per minute" } } }).fn }))
      .rejects.toMatchObject({ reason: "busy" });
    await expect(generate({ key, parts: [{ text: "x" }], fetcher: fakeFetch({ status: 429, body: { error: { message: "daily limit" } } }).fn }))
      .rejects.toMatchObject({ reason: "quota" });
  });
  it("blames the key on a 400 or a 403, which is what Google sends for a bad one", async () => {
    for (const status of [400, 403]) {
      await expect(generate({ key, parts: [{ text: "x" }], fetcher: fakeFetch({ status }).fn })).rejects.toMatchObject({ reason: "key" });
    }
  });
  it("says so plainly when the connection fails or nothing comes back", async () => {
    await expect(generate({ key, parts: [{ text: "x" }], fetcher: fakeFetch({ throws: true }).fn })).rejects.toMatchObject({ reason: "network" });
    await expect(generate({ key, parts: [{ text: "x" }], fetcher: fakeFetch({ body: reply("   ") }).fn })).rejects.toMatchObject({ reason: "empty" });
  });
  it("joins a reply that came back in pieces", async () => {
    const f = fakeFetch({ body: { candidates: [{ content: { parts: [{ text: "one " }, { text: "two" }] } }] } });
    expect(await generate({ key, parts: [{ text: "x" }], fetcher: f.fn })).toBe("one two");
  });
});

describe("reading what came back", () => {
  it("takes plain JSON", () => {
    expect(readJson<{ a: number }>('{"a":1}')).toEqual({ a: 1 });
  });
  it("takes JSON the model wrapped in a code fence", () => {
    expect(readJson<{ a: number }>('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
  it("digs the JSON out of a sentence around it", () => {
    expect(readJson<{ a: number }>('Here you go: {"a":1} hope that helps')).toEqual({ a: 1 });
  });
  it("takes a list as happily as an object", () => {
    expect(readJson<number[]>("[1,2,3]")).toEqual([1, 2, 3]);
  });
  it("throws rather than hand back nonsense", () => {
    expect(() => readJson("not json at all")).toThrow(AiError);
  });
});

describe("sending a photo", () => {
  it("base64s the bytes and keeps the type", async () => {
    const part = await filePart(new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }));
    expect(part.inlineData?.mimeType).toBe("image/jpeg");
    expect(part.inlineData?.data).toBe(btoa("\u0001\u0002\u0003"));
  });
  it("falls back to a sensible type when the blob has none", async () => {
    const part = await filePart(new Blob([new Uint8Array([1])]));
    expect(part.inlineData?.mimeType).toBe("image/jpeg");
  });
});
