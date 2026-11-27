// The optional PIN. Money is the kind of thing you hand someone your unlocked phone next to,
// so Kobo can sit behind a passcode and lock itself again when left idle.
//
// The PIN is never stored: only PBKDF2-SHA-256 over it with a random salt, which is what the
// typed PIN is checked against. This is a lock on the screen, not encryption — the data in
// IndexedDB is still plain, and the privacy page says so rather than implying otherwise.

import { useSyncExternalStore } from "react";
import { settings, setSettings } from "./store";

const ITERATIONS = 310_000;
const SESSION_KEY = "kobo:unlocked";

const bytesToHex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, "0")).join("");

export async function hashPin(pin: string, saltHex: string): Promise<string> {
  const enc = new TextEncoder();
  const salt = Uint8Array.from(saltHex.match(/.{2}/g) ?? [], h => parseInt(h, 16));
  const key = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as unknown as BufferSource, iterations: ITERATIONS }, key, 256);
  return bytesToHex(new Uint8Array(bits));
}

export const newSalt = () => bytesToHex(crypto.getRandomValues(new Uint8Array(16)));

export async function setPin(pin: string): Promise<void> {
  const salt = newSalt();
  setSettings({ pinSalt: salt, pinHash: await hashPin(pin, salt) });
  markUnlocked();
}
export function clearPin() {
  setSettings({ pinSalt: null, pinHash: null });
  markUnlocked();
}
export async function checkPin(pin: string): Promise<boolean> {
  const s = settings();
  if (!s.pinHash || !s.pinSalt) return true;
  const got = await hashPin(pin, s.pinSalt);
  // Both strings are the same length and come from the same hash, so a plain compare is fine here.
  return got === s.pinHash;
}

export const hasPin = () => !!settings().pinHash;

// ── Locked or not ──────────────────────────────────────────────────────────
let locked = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach(f => f());
export const useLocked = () => useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb); }, () => locked);
export const isLocked = () => locked;

export function markUnlocked() {
  locked = false;
  lastActive = Date.now();
  try { sessionStorage.setItem(SESSION_KEY, "1"); } catch {}
  emit();
}
export function lockNow() {
  if (!hasPin()) return;
  locked = true;
  try { sessionStorage.removeItem(SESSION_KEY); } catch {}
  emit();
}

let lastActive = Date.now();
let started = false;

/**
 * Locks on opening (unless this tab was already unlocked) and after the idle time in Settings.
 * Call once the stored data has loaded, so the PIN is known before the first screen shows.
 */
export function startLock() {
  if (started) return;
  started = true;
  let unlockedHere = false;
  try { unlockedHere = sessionStorage.getItem(SESSION_KEY) === "1"; } catch {}
  locked = hasPin() && !unlockedHere;
  emit();

  const touch = () => { lastActive = Date.now(); };
  for (const ev of ["pointerdown", "keydown", "visibilitychange"] as const) {
    window.addEventListener(ev, () => { if (document.visibilityState === "visible") touch(); }, { passive: true });
  }
  setInterval(() => {
    const mins = settings().lockAfterMinutes;
    if (!hasPin() || locked || mins <= 0) return;
    if (Date.now() - lastActive > mins * 60_000) lockNow();
  }, 15_000);
}

// ── Biometric unlock ───────────────────────────────────────────────────────
// Where the device offers it, a fingerprint or face can stand in for typing the PIN. The
// browser only tells us "the right person is here"; the PIN itself stays the thing that is
// checked, so this is a shortcut, never a second password.

const CRED_KEY = "kobo:biometric";

export const biometricAvailable = async () => {
  try {
    return typeof PublicKeyCredential !== "undefined"
      && !!(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.());
  } catch { return false; }
};
export const biometricOn = () => { try { return !!localStorage.getItem(CRED_KEY); } catch { return false; } };

/** Registers this device's fingerprint/face. Needs a PIN to already be set. */
export async function enableBiometric(): Promise<boolean> {
  if (!hasPin()) return false;
  try {
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: { name: "Kobo" },
        user: { id: crypto.getRandomValues(new Uint8Array(16)), name: "kobo", displayName: "Kobo" },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "preferred" },
        timeout: 60_000,
      },
    })) as PublicKeyCredential | null;
    if (!cred) return false;
    localStorage.setItem(CRED_KEY, bytesToHex(new Uint8Array(cred.rawId)));
    return true;
  } catch { return false; }
}
export function disableBiometric() { try { localStorage.removeItem(CRED_KEY); } catch {} }

/** Asks for the fingerprint/face. True unlocks; false just means "type the PIN instead". */
export async function biometricUnlock(): Promise<boolean> {
  const idHex = (() => { try { return localStorage.getItem(CRED_KEY); } catch { return null; } })();
  if (!idHex) return false;
  try {
    const id = Uint8Array.from(idHex.match(/.{2}/g) ?? [], h => parseInt(h, 16));
    const got = await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        allowCredentials: [{ type: "public-key", id: id as unknown as BufferSource }],
        userVerification: "required",
        timeout: 60_000,
      },
    });
    if (!got) return false;
    markUnlocked();
    return true;
  } catch { return false; }
}
