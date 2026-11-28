import { useEffect, useRef, useState } from "react";
import { Delete, Fingerprint, Lock } from "lucide-react";
import { biometricOn, biometricUnlock, checkPin, markUnlocked } from "../lib/lock";
import { buzz } from "../lib/haptics";
import { cx } from "./ui";

/** The passcode screen. Nothing of the app is rendered behind it. */
export function LockScreen() {
  const [pin, setPin] = useState("");
  const [wrong, setWrong] = useState(false);
  const [tries, setTries] = useState(0);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  // Offer the fingerprint straight away, so the usual way in is one tap.
  useEffect(() => { if (biometricOn()) void biometricUnlock(); }, []);
  useEffect(() => { field.current?.focus(); }, []);

  const submit = async (value: string) => {
    if (busy) return;
    setBusy(true);
    const ok = await checkPin(value);
    setBusy(false);
    if (ok) { markUnlocked(); return; }
    buzz("warn");
    setWrong(true);
    setTries(t => t + 1);
    setPin("");
    // A wrong PIN costs a moment, which is enough to make guessing tedious.
    setTimeout(() => setWrong(false), 900);
  };

  const press = (d: string) => {
    buzz("tap");
    const next = (pin + d).slice(0, 8);
    setPin(next);
    if (next.length >= 4) void submit(next);
  };

  return (
    <div className="grid min-h-screen place-items-center px-6">
      <div className="w-full max-w-xs text-center">
        <div className="mx-auto mb-4 grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent-strong"><Lock size={22} /></div>
        <h1 className="font-display text-3xl">Kobo</h1>
        <p className="mt-1 text-[13px] text-muted">{wrong ? "That PIN isn't right." : "Enter your PIN"}</p>

        {biometricOn() && (
          <button
            type="button"
            onClick={() => void biometricUnlock()}
            className="mx-auto mt-6 flex items-center gap-2 rounded-full bg-accent-soft px-4 py-2.5 text-[13.5px] font-medium text-accent-strong active:scale-95"
          >
            <Fingerprint size={18} /> Unlock with your fingerprint
          </button>
        )}

        <div className={cx("mt-6 flex justify-center gap-2.5", wrong && "animate-pulse")}>
          {Array.from({ length: Math.max(4, pin.length) }, (_, i) => (
            <span key={i} className={cx("size-3 rounded-full border", i < pin.length ? "border-accent bg-accent" : "border-border-strong")} />
          ))}
        </div>

        {/* A real input, so a desktop keyboard and a password manager both work. */}
        <form onSubmit={e => { e.preventDefault(); void submit(pin); }}>
          <input
            ref={field} type="password" inputMode="numeric" autoComplete="current-password" aria-label="PIN"
            value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))}
            className="sr-only"
          />
          <div className="mt-6 grid grid-cols-3 gap-2.5">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map(d => <Key key={d} onClick={() => press(d)}>{d}</Key>)}
            {biometricOn()
              ? <Key onClick={() => void biometricUnlock()} aria-label="Unlock with your fingerprint"><Fingerprint size={20} /></Key>
              : <span />}
            <Key onClick={() => press("0")}>0</Key>
            <Key onClick={() => setPin(p => p.slice(0, -1))} aria-label="Delete"><Delete size={18} /></Key>
          </div>
        </form>

        {tries >= 3 && (
          <p className="mt-6 text-[12px] text-faint">
            Forgotten it? The PIN can't be recovered — it was never stored. Clearing this site's data in your browser removes Kobo from this device; your figures come back from your Drive when you sign in again.
          </p>
        )}
      </div>
    </div>
  );
}

function Key({ children, onClick, ...p }: { children: React.ReactNode; onClick: () => void } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" onClick={onClick} {...p}
      className="grid h-[clamp(56px,8vh,68px)] place-items-center rounded-2xl bg-surface-2 text-[21px] font-medium tabular transition-colors hover:bg-surface-3 active:scale-95">
      {children}
    </button>
  );
}
