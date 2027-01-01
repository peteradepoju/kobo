import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { ArrowRight, Search } from "lucide-react";
import { Modal, cx } from "./ui";
import { closePalette, editTx, openTx, useUI } from "../lib/ui-state";
import { catEmoji, methodLabel, money as fmtMoney } from "../lib/money";
import { niceDay } from "../lib/dates";
import { useColl, useSettings } from "../lib/store";

const PLACES = [
  { label: "Overview", to: "/" },
  { label: "Entries", to: "/transactions" },
  { label: "Bills", to: "/bills" },
  { label: "Loans & owing", to: "/loans" },
  { label: "Savings", to: "/savings" },
  { label: "Budgets", to: "/budgets" },
  { label: "The plan", to: "/plan" },
  { label: "Something extra came in (split it)", to: "/split" },
  { label: "Months ahead (forecast)", to: "/forecast" },
  { label: "Reports", to: "/reports" },
  { label: "Import", to: "/import" },
  { label: "Settings", to: "/settings" },
];

/** ⌘K: jump to a screen, or find an entry by note, category or amount. */
export function Palette() {
  const ui = useUI();
  const nav = useNavigate();
  const s = useSettings();
  const tx = useColl("transactions");
  const [q, setQ] = useState("");
  useEffect(() => { if (ui.palette) setQ(""); }, [ui.palette]);

  const screens = useMemo(() => PLACES.filter(p => p.label.toLowerCase().includes(q.toLowerCase())), [q]);
  const found = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return [];
    return tx
      .filter(t => `${t.note ?? ""} ${t.category} ${t.amount}`.toLowerCase().includes(needle))
      .sort((a, b) => b.day.localeCompare(a.day))
      .slice(0, 8);
  }, [tx, q]);

  const go = (to: string) => { closePalette(); nav(to); };

  return (
    <Modal open={ui.palette} onClose={closePalette} bare>
      <div className="border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <Search size={16} className="text-faint" />
          <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Find an entry, or jump to a screen" aria-label="Search"
            className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-faint" />
        </div>
      </div>
      <div className="max-h-[60vh] overflow-y-auto p-2">
        {!q && (
          <div className="mb-2 grid grid-cols-2 gap-2 px-1">
            <button onClick={() => { closePalette(); openTx({ kind: "expense" }); }} className="rounded-xl bg-accent px-3 py-2.5 text-[13.5px] font-medium text-on-accent">Money out</button>
            <button onClick={() => { closePalette(); openTx({ kind: "income" }); }} className="rounded-xl border border-border px-3 py-2.5 text-[13.5px] font-medium">Money in</button>
          </div>
        )}
        {screens.length > 0 && (
          <>
            <p className="px-2 py-1 text-[11px] uppercase tracking-wider text-faint">Screens</p>
            {screens.map(p => (
              <button key={p.to} onClick={() => go(p.to)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-[13.5px] hover:bg-surface-2">
                <span className="flex-1">{p.label}</span>
                <ArrowRight size={14} className="text-faint" />
              </button>
            ))}
          </>
        )}
        {found.length > 0 && (
          <>
            <p className="px-2 py-1 text-[11px] uppercase tracking-wider text-faint">Entries</p>
            {found.map(t => (
              <button key={t.id} onClick={() => { closePalette(); editTx(t.id); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-surface-2">
                <span aria-hidden>{catEmoji(t.category, t.kind)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px]">{t.note || t.category}</span>
                  <span className="block truncate text-[11px] text-faint">{[niceDay(t.day), methodLabel(t.method)].filter(Boolean).join(" · ")}</span>
                </span>
                <span className={cx("text-[13px] font-medium tabular", t.kind === "income" && "text-success")}>
                  {t.kind === "income" ? "+" : "−"}{fmtMoney(Number(t.amount), t.currency)}
                </span>
              </button>
            ))}
          </>
        )}
        {q && !screens.length && !found.length && (
          <p className="px-3 py-6 text-center text-[13px] text-muted">Nothing matches “{q}”. {s.base === "NGN" ? "Amounts can be searched too, like 15000." : ""}</p>
        )}
      </div>
    </Modal>
  );
}
