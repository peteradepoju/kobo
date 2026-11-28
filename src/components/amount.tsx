import { useRef } from "react";
import { X } from "lucide-react";
import { CURRENCIES, cleanAmountInput, money, parseAmount, symbolOf, withCommas } from "../lib/money";
import { cx } from "./ui";

/** The big amount box. One job: let a thumb type a number fast and see what it means. */
export function Amount({ raw, setRaw, currency, onCurrency, label, tone, autoFocus, quick, noKeyboard }: {
  raw: string;
  setRaw: (v: string) => void;
  currency: string;
  onCurrency?: (c: string) => void;
  label?: string;
  tone?: "expense" | "income";
  autoFocus?: boolean;
  /** The +500 / +1k chips, for the entry sheet. */
  quick?: number[];
  /** On a phone Kobo's own keypad types into this, so the OS keyboard must stay shut. */
  noKeyboard?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const value = parseAmount(raw);
  const colour = tone === "expense" ? "text-danger" : tone === "income" ? "text-success" : "text-fg";
  return (
    <div className="rounded-2xl border border-border bg-surface px-4 py-3 focus-within:border-accent">
      {label && <p className="text-[11px] font-medium text-muted">{label}</p>}
      <div className="flex items-center gap-2">
        {onCurrency ? (
          <select
            value={currency}
            onChange={e => onCurrency(e.target.value)}
            aria-label="Currency"
            className={cx("-ml-1 shrink-0 cursor-pointer appearance-none bg-transparent pr-1 text-[28px] font-semibold leading-none outline-none", colour)}
          >
            {CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.symbol}</option>)}
          </select>
        ) : (
          <span className={cx("shrink-0 text-[28px] font-semibold leading-none", colour)}>{symbolOf(currency)}</span>
        )}
        <input
          ref={ref}
          autoFocus={autoFocus}
          inputMode={noKeyboard ? "none" : "decimal"}
          readOnly={noKeyboard}
          autoComplete="off"
          enterKeyHint="done"
          aria-label="Amount"
          value={withCommas(raw)}
          placeholder="0"
          onChange={e => setRaw(cleanAmountInput(e.target.value))}
          className={cx("no-ring min-w-0 flex-1 bg-transparent text-[32px] font-semibold tracking-tight tabular outline-none placeholder:text-faint", colour)}
        />
        {raw && (
          <button type="button" onClick={() => { setRaw(""); ref.current?.focus(); }} aria-label="Clear amount" className="text-faint hover:text-fg">
            <X size={16} />
          </button>
        )}
      </div>
      <p className="mt-0.5 h-4 text-[12px] text-muted">
        {raw ? (value ? (/[km]/i.test(raw) ? `= ${money(value, currency)}` : "") : "Type a number, like 2500 or 5k") : ""}
      </p>
      {quick && (
        <div className="mt-1 flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          {quick.map(q => (
            <button
              type="button"
              key={q}
              onClick={() => setRaw(String((value ?? 0) + q))}
              className="shrink-0 rounded-full bg-surface-2 px-3 py-1.5 text-[12.5px] font-medium hover:bg-surface-3"
            >
              +{q >= 1000 ? `${q / 1000}k` : q}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export const QUICK_ADDS = [500, 1000, 2000, 5000, 10000, 20000];
