// Your own Gemini key. Calls go from this device straight to Google; Kobo has no server to
// route them through and never sees the key. It is optional: everything in Kobo works without
// it, and nothing is sent anywhere until you ask for a receipt to be read.

export const AI_STUDIO_URL = "https://aistudio.google.com/apikey";
const BASE = "https://generativelanguage.googleapis.com/v1beta";
export const DEFAULT_MODEL = "gemini-flash-latest";
/** The "-latest" names follow Google's current Flash models; fixed versions get retired. */
export const MODELS = ["gemini-flash-latest", "gemini-flash-lite-latest"];

/**
 * A loose check that catches paste mistakes only (an empty box, a sentence, half a key).
 * Google has changed its key format before ("AIza…", then "AQ.…"), so no prefix is assumed:
 * any single unbroken token of key-like characters passes and Google's own check decides.
 */
export function looksLikeKey(k: string): boolean {
  return /^[A-Za-z0-9._~+/=:-]{20,512}$/.test(k.trim());
}

export type KeyCheck = { ok: true } | { ok: false; reason: "format" | "invalid" | "not_enabled" | "quota" | "network" };

export async function checkKey(key: string, fetcher: typeof fetch = fetch): Promise<KeyCheck> {
  const k = key.trim();
  if (!looksLikeKey(k)) return { ok: false, reason: "format" };
  try {
    const res = await fetcher(`${BASE}/models?pageSize=1`, { headers: { "x-goog-api-key": k } });
    if (res.ok) return { ok: true };
    const body = await res.json().catch(() => ({}));
    const msg = JSON.stringify(body);
    if (res.status === 429) return { ok: false, reason: "quota" };
    if (/SERVICE_DISABLED|has not been used|is disabled/i.test(msg)) return { ok: false, reason: "not_enabled" };
    return { ok: false, reason: "invalid" };
  } catch {
    return { ok: false, reason: "network" };
  }
}

export const KEY_PROBLEM: Record<Exclude<KeyCheck, { ok: true }>["reason"], string> = {
  format: "That doesn't look like a whole key yet. Copy the full key from AI Studio (use its Copy button) and paste it here.",
  invalid: "Google didn't accept this key. Copy it again from AI Studio and paste it here.",
  not_enabled: "This key's project doesn't have the Gemini API turned on. In AI Studio, create the key again and choose “Create API key in new project”.",
  quota: "This key has used up today's free allowance. It will work again tomorrow, or you can use another key.",
  network: "Couldn't reach Google. Check your connection and try again.",
};

export class AiError extends Error {
  constructor(public reason: "quota" | "busy" | "key" | "network" | "empty" | "other", public detail?: string) { super(reason); }
}
export const AI_PROBLEM: Record<AiError["reason"], string> = {
  quota: "Your Gemini key has reached Google's free daily limit. It resets within a day.",
  busy: "Google is limiting how fast your key can ask right now. Wait a minute and try again.",
  key: "Google didn't accept your Gemini key. Check it under Settings → AI.",
  network: "Couldn't reach Google. Check your connection and try again.",
  empty: "The AI didn't send anything useful back. Try again.",
  other: "Something went wrong with the AI. Try again in a moment.",
};
export const aiMessage = (e: unknown) => (e instanceof AiError ? AI_PROBLEM[e.reason] : AI_PROBLEM.other);

export interface Part { text?: string; inlineData?: { mimeType: string; data: string } }

interface GenOpts {
  key: string;
  model?: string;
  parts: Part[];
  system?: string;
  /** Ask Google for JSON only, which saves unpicking prose around it. */
  json?: boolean;
  maxTokens?: number;
  fetcher?: typeof fetch;
}

/** One call to Gemini. Returns the text it produced. */
export async function generate({ key, model, parts, system, json, maxTokens = 1024, fetcher = fetch }: GenOpts): Promise<string> {
  const k = key.trim();
  if (!k) throw new AiError("key");
  const body = {
    contents: [{ role: "user", parts }],
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    generationConfig: {
      temperature: json ? 0 : 0.4,
      maxOutputTokens: maxTokens,
      ...(json ? { responseMimeType: "application/json" } : {}),
    },
  };
  let res: Response;
  try {
    res = await fetcher(`${BASE}/models/${model || DEFAULT_MODEL}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": k },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AiError("network");
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    if (res.status === 429) throw new AiError(/per minute|rate/i.test(text) ? "busy" : "quota", text.slice(0, 300));
    if (res.status === 400 || res.status === 403) throw new AiError("key", text.slice(0, 300));
    throw new AiError("other", `${res.status} ${text.slice(0, 300)}`);
  }
  const out = (await res.json().catch(() => null)) as { candidates?: { content?: { parts?: { text?: string }[] } }[] } | null;
  const text = out?.candidates?.[0]?.content?.parts?.map(p => p.text ?? "").join("").trim() ?? "";
  if (!text) throw new AiError("empty");
  return text;
}

/** Reads the JSON out of a reply, even when the model wrapped it in a code fence. */
export function readJson<T>(text: string): T {
  const cleaned = text.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try { return JSON.parse(cleaned) as T; } catch {}
  const start = cleaned.search(/[[{]/);
  const end = Math.max(cleaned.lastIndexOf("]"), cleaned.lastIndexOf("}"));
  if (start >= 0 && end > start) {
    try { return JSON.parse(cleaned.slice(start, end + 1)) as T; } catch {}
  }
  throw new AiError("empty", text.slice(0, 200));
}

/** A file as Gemini wants it: base64, with its type. */
export async function filePart(file: Blob): Promise<Part> {
  const buf = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < buf.length; i += 0x8000) binary += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { inlineData: { mimeType: file.type || "image/jpeg", data: btoa(binary) } };
}
