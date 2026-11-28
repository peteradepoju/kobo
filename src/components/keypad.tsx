import { Delete } from "lucide-react";
import { buzz } from "../lib/haptics";
import { cx } from "./ui";

// The amount keypad. On a phone the OS keyboard covers half the screen, slides the layout
// about and puts the digits wherever it likes; this keeps the amount in view, the keys under
// your thumb and the size of them honest — every key is at least 56px tall.

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

export function Keypad({ value, onChange, onDone, doneLabel, disabled }: {
  value: string;
  onChange: (next: string) => void;
  onDone?: () => void;
  doneLabel?: string;
  disabled?: boolean;
}) {
  const press = (k: string) => {
    buzz("tap");
    if (k === "⌫") { onChange(value.slice(0, -1)); return; }
    // One dot only, and never a leading one: ".5" is a typo, "0.5" is an amount.
    if (k === ".") { onChange(value.includes(".") ? value : value === "" ? "0." : value + "."); return; }
    if (k === "000") { onChange(value === "" ? "" : value + "000"); return; }
    // Two decimal places is as fine as money gets.
    if (value.includes(".") && value.split(".")[1].length >= 2) return;
    onChange(value === "0" ? k : value + k);
  };

  const key = "grid h-[clamp(52px,7.6vh,64px)] place-items-center rounded-2xl text-[22px] font-medium tabular transition-colors select-none active:scale-[0.97]";
  return (
    <div className="grid grid-cols-3 gap-2">
      {KEYS.map(k => (
        <button key={k} type="button" onClick={() => press(k)} className={cx(key, "bg-surface-2 hover:bg-surface-3")}>{k}</button>
      ))}
      <button type="button" onClick={() => press("000")} className={cx(key, "bg-surface-2 text-[18px] text-muted hover:bg-surface-3")}>000</button>
      <button type="button" onClick={() => press("0")} className={cx(key, "bg-surface-2 hover:bg-surface-3")}>0</button>
      <button type="button" onClick={() => press("⌫")} aria-label="Delete the last digit" className={cx(key, "bg-surface-2 text-muted hover:bg-surface-3")}>
        <Delete size={20} />
      </button>
      {onDone && (
        <button
          type="button"
          onClick={() => { buzz("bump"); onDone(); }}
          disabled={disabled}
          className={cx(key, "col-span-3 bg-accent text-[16px] font-semibold text-on-accent disabled:opacity-40")}
        >
          {doneLabel ?? "Save"}
        </button>
      )}
    </div>
  );
}
