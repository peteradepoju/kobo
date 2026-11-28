import { useMemo, useState } from "react";
import { Link } from "react-router";
import { AlertTriangle, ChevronRight, HandCoins, Lightbulb, PiggyBank, Plus, Repeat } from "lucide-react";
import { Bars, CategoryBars } from "../components/charts";
import { Modal, Note, cx } from "../components/ui";
import { balance, insights, owing, savingsTotal, summarize, monthsBack } from "../lib/compute";
import { missed, nextDue } from "../lib/bill-math";
import { daysInMonth, monthLabel, niceDay, shiftMonth, thisMonth, today as todayFn } from "../lib/dates";
import { buzz } from "../lib/haptics";
import { catEmoji, money as fmtMoney } from "../lib/money";
import { useColl, useSettings } from "../lib/store";
import { editTx, openTx } from "../lib/ui-state";

/**
 * The phone home screen. A phone is held in one hand, often for ten seconds, usually to answer
 * one question: how am I doing, and is anything due? So that is the top of the screen, then
 * today's entries. The charts are still here — a tap away rather than a scroll away — because
 * on a phone a long page of them is a page nobody reaches the end of.
 *
 * Swiping left and right changes the month, which is quicker than aiming at an arrow.
 */
export function PhoneOverview() {
  const [month, setMonth] = useState(thisMonth());
  const [sheet, setSheet] = useState<"where" | "days" | "months" | null>(null);
  const s = useSettings();
  const tx = useColl("transactions");
  const places = useColl("places");
  const entries = useColl("entries");
  const budgets = useColl("budgets");
  const loans = useColl("loans");
  const payments = useColl("payments");
  const bills = useColl("bills");
  const today = todayFn();
  const money = (v: number, opts?: { compact?: boolean }) => fmtMoney(v, s.base, opts);

  const now = useMemo(() => summarize(month, tx, places, entries, s.base, s.rates), [month, tx, places, entries, s.base, s.rates]);
  const prev = useMemo(() => summarize(shiftMonth(month, -1), tx, places, entries, s.base, s.rates), [month, tx, places, entries, s.base, s.rates]);
  const bal = useMemo(() => balance(tx, places, entries, s.base, s.rates, s.opening), [tx, places, entries, s.base, s.rates, s.opening]);
  const saved = useMemo(() => savingsTotal(places, entries, s.base, s.rates), [places, entries, s.base, s.rates]);
  const owed = useMemo(() => owing(loans, payments, s.base, s.rates, today), [loans, payments, s.base, s.rates, today]);
  const lines = useMemo(() => insights(now, prev, budgets, v => money(v), today), [now, prev, budgets, s.base, today]); // eslint-disable-line react-hooks/exhaustive-deps

  const todays = useMemo(() => tx.filter(t => t.day === today).sort((a, b) => (b.time ?? "").localeCompare(a.time ?? "")), [tx, today]);
  const recent = useMemo(() => [...now.tx].sort((a, b) => `${b.day}${b.time ?? ""}`.localeCompare(`${a.day}${a.time ?? ""}`)).slice(0, 6), [now.tx]);
  const spentToday = todays.filter(t => t.kind === "expense").reduce((a, t) => a + (Number(t.amount) || 0), 0);

  const lateBills = bills.filter(b => !b.archived && missed(b, today).length);
  const nextBill = bills.filter(b => !b.archived).map(b => ({ bill: b, next: nextDue(b, today) })).filter(x => x.next)
    .sort((a, b) => a.next!.due.localeCompare(b.next!.due))[0];
  const needsYou = lateBills.length > 0 || owed.overdue;

  // Swiping the month across is quicker than aiming at a small arrow.
  const swipe = useSwipe(dir => { buzz("tap"); setMonth(m => shiftMonth(m, dir === "left" ? 1 : -1)); });

  const cats = [...now.byCategory].sort((a, b) => b[1] - a[1]);
  const days = useMemo(() => Array.from({ length: daysInMonth(month) }, (_, i) => {
    const d = `${month}-${String(i + 1).padStart(2, "0")}`;
    return { label: `${i + 1} ${monthLabel(month, true)}`, short: String(i + 1), values: [Math.round(now.byDay.get(d) ?? 0)] };
  }), [month, now]);
  const trend = useMemo(() => monthsBack(month, 6, tx, places, entries, s.base, s.rates), [month, tx, places, entries, s.base, s.rates]);

  return (
    <div className="px-4 pb-4 pt-1" {...swipe}>
      {/* How am I doing — the question the app gets opened for. */}
      <section className="card overflow-hidden">
        <div className="p-4">
          <div className="flex items-center gap-2">
            <p className="flex-1 text-[12px] text-muted">Available</p>
            <MonthPill month={month} onChange={setMonth} />
          </div>
          <p className={cx("mt-0.5 text-[34px] font-semibold leading-none tabular", bal.available < 0 && "text-danger")}>
            {money(bal.available)}
          </p>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <Stat label="In" value={money(now.income, { compact: true })} />
            <Stat label="Out" value={money(now.expense, { compact: true })} />
            <Stat label="Saved" value={money(Math.max(0, now.saved), { compact: true })} />
          </div>
        </div>
        <div className="flex border-t border-border">
          <button onClick={() => { buzz("tap"); openTx({ kind: "expense" }); }} className="flex flex-1 items-center justify-center gap-1.5 py-3 text-[13.5px] font-medium text-danger active:bg-surface-2">
            <Plus size={15} /> Money out
          </button>
          <span className="w-px bg-border" />
          <button onClick={() => { buzz("tap"); openTx({ kind: "income" }); }} className="flex flex-1 items-center justify-center gap-1.5 py-3 text-[13.5px] font-medium text-success active:bg-surface-2">
            <Plus size={15} /> Money in
          </button>
        </div>
      </section>

      {/* Anything that wants paying, and nothing else, right under your thumb. */}
      {needsYou && (
        <section className="mt-3 space-y-2">
          {lateBills.length > 0 && (
            <Link to="/bills" className="card flex items-center gap-3 border-danger/40 bg-danger/5 p-3.5 active:bg-danger/10">
              <Repeat size={18} className="shrink-0 text-danger" />
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-medium">{lateBills.length} bill{lateBills.length === 1 ? "" : "s"} past due</span>
                <span className="block truncate text-[11.5px] text-muted">{lateBills.map(b => b.name).join(", ")}</span>
              </span>
              <ChevronRight size={16} className="shrink-0 text-danger" />
            </Link>
          )}
          {owed.overdue && (
            <Link to="/loans" className="card flex items-center gap-3 border-danger/40 bg-danger/5 p-3.5 active:bg-danger/10">
              <HandCoins size={18} className="shrink-0 text-danger" />
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-medium">A repayment is overdue</span>
                <span className="block truncate text-[11.5px] text-muted">
                  {owed.next?.state.next ? `${fmtMoney(owed.next.state.next.amount - owed.next.state.next.paid, owed.next.loan.currency)} to ${owed.next.loan.counterparty}` : money(owed.owe)}
                </span>
              </span>
              <ChevronRight size={16} className="shrink-0 text-danger" />
            </Link>
          )}
        </section>
      )}

      {/* The three standing facts, as a strip rather than three tall cards. */}
      <section className="mt-3 grid grid-cols-3 gap-2">
        <Chip to="/savings" icon={<PiggyBank size={15} />} label="Saved" value={money(saved.total, { compact: true })} />
        <Chip to="/loans" icon={<HandCoins size={15} />} label="You owe" value={money(owed.owe, { compact: true })} tone={owed.owe > 0 ? "danger" : undefined} />
        <Chip to="/bills" icon={<Repeat size={15} />} label={nextBill ? "Next bill" : "Bills"}
          value={nextBill ? fmtMoney(Number(nextBill.bill.amount), nextBill.bill.currency, { compact: true }) : "—"}
          hint={nextBill ? niceDay(nextBill.next!.due, today) : undefined} />
      </section>

      {now.missing > 0 && (
        <div className="mt-3">
          <Note><AlertTriangle size={14} className="mt-px shrink-0 text-warning" />
            <span>{now.missing} {now.missing === 1 ? "entry has" : "entries have"} no exchange rate, so they aren't counted.</span>
          </Note>
        </div>
      )}

      {/* Today, because that is what you just recorded and want to see land. */}
      <section className="mt-4">
        <h2 className="mb-1.5 flex items-baseline px-1">
          <span className="eyebrow flex-1">{todays.length ? "Today" : `${monthLabel(month, true)} so far`}</span>
          {todays.length > 0 && <span className="text-[12px] text-muted tabular">{money(spentToday)} out</span>}
        </h2>
        {(todays.length ? todays : recent).length === 0 ? (
          <p className="card p-4 text-center text-[13px] text-muted">
            Nothing recorded yet. Tap <b>Money out</b> and type it the way you'd say it — “5k”.
          </p>
        ) : (
          <ul className="card divide-y divide-border overflow-hidden">
            {(todays.length ? todays : recent).map(t => (
              <li key={t.id}>
                <button onClick={() => { buzz("tap"); editTx(t.id); }} className="flex w-full items-center gap-3 px-3.5 py-3 text-left active:bg-surface-2">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-[17px]" aria-hidden>{catEmoji(t.category, t.kind)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px]">{t.note || t.category}</span>
                    <span className="block truncate text-[11.5px] text-faint">{todays.length ? t.category : `${niceDay(t.day, today)} · ${t.category}`}</span>
                  </span>
                  <span className={cx("text-[14.5px] font-medium tabular", t.kind === "income" && "text-success")}>
                    {t.kind === "income" ? "+" : "−"}{fmtMoney(Number(t.amount), t.currency)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <Link to="/transactions" className="mt-2 flex items-center justify-center gap-1 py-2 text-[13px] text-accent">
          All entries <ChevronRight size={14} />
        </Link>
      </section>

      {lines.length > 0 && (
        <section className="card mt-3 p-3.5">
          <ul className="space-y-1.5">
            {lines.slice(0, 3).map((t, i) => (
              <li key={i} className="flex gap-2 text-[12.5px]"><Lightbulb size={13} className="mt-0.5 shrink-0 text-accent" />{t}</li>
            ))}
          </ul>
        </section>
      )}

      {/* The charts, a tap away rather than a long scroll. */}
      {now.tx.length > 0 && (
        <section className="mt-3 grid grid-cols-3 gap-2">
          <Peek label="Where it went" onClick={() => setSheet("where")} />
          <Peek label="Day by day" onClick={() => setSheet("days")} />
          <Peek label="Six months" onClick={() => setSheet("months")} />
        </section>
      )}

      <Modal open={sheet === "where"} onClose={() => setSheet(null)} title={`Where it went · ${monthLabel(month)}`}>
        <CategoryBars
          rows={cats.map(([label, value]) => ({ label, value, emoji: catEmoji(label, "expense") }))}
          total={now.expense}
          fmt={v => money(v)}
          limitOf={label => { const b = budgets.find(x => x.category === label); return b ? Number(b.amount) : undefined; }}
        />
      </Modal>
      <Modal open={sheet === "days"} onClose={() => setSheet(null)} title={`Day by day · ${monthLabel(month)}`}>
        <Bars data={days} series={["Money out"]} fmt={v => money(v)} labelEvery={5} />
      </Modal>
      <Modal open={sheet === "months"} onClose={() => setSheet(null)} title="The last six months">
        <Bars
          data={trend.map(m => ({ label: monthLabel(m.month), short: monthLabel(m.month, true).split(" ")[0], values: [Math.round(m.income), Math.round(m.expense), Math.round(Math.max(0, m.saved))] }))}
          series={["Money in", "Money out", "Saved"]}
          fmt={v => money(v)}
          height={200}
        />
      </Modal>
    </div>
  );
}

const Stat = ({ label, value }: { label: string; value: string }) => (
  <div className="rounded-xl bg-surface-2/60 px-1 py-2">
    <p className="text-[10.5px] text-muted">{label}</p>
    <p className="truncate text-[14px] font-semibold tabular">{value}</p>
  </div>
);

const Chip = ({ to, icon, label, value, hint, tone }: { to: string; icon: React.ReactNode; label: string; value: string; hint?: string; tone?: "danger" }) => (
  <Link to={to} className="card min-w-0 p-3 active:bg-surface-2">
    <p className="flex items-center gap-1 truncate text-[11px] text-muted">{icon}{label}</p>
    <p className={cx("mt-0.5 truncate text-[15px] font-semibold tabular", tone === "danger" && "text-danger")}>{value}</p>
    {hint && <p className="truncate text-[10.5px] text-faint">{hint}</p>}
  </Link>
);

const Peek = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button onClick={() => { buzz("tap"); onClick(); }} className="card px-2 py-2.5 text-[12px] text-muted active:bg-surface-2">{label}</button>
);

/** The month, and a way back to this one when you've wandered. */
function MonthPill({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  const now = thisMonth();
  return month === now
    ? <span className="rounded-full bg-surface-2 px-2.5 py-1 text-[11.5px] text-muted">{monthLabel(month, true)}</span>
    : (
      <button onClick={() => { buzz("tap"); onChange(now); }} className="rounded-full bg-accent-soft px-2.5 py-1 text-[11.5px] font-medium text-accent-strong">
        {monthLabel(month, true)} · back to now
      </button>
    );
}

/** A horizontal drag that isn't really a scroll: enough to mean it, flat enough to be sideways. */
function useSwipe(onSwipe: (dir: "left" | "right") => void) {
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: React.TouchEvent) => setStart({ x: e.touches[0].clientX, y: e.touches[0].clientY }),
    onTouchEnd: (e: React.TouchEvent) => {
      if (!start) return;
      const dx = e.changedTouches[0].clientX - start.x;
      const dy = e.changedTouches[0].clientY - start.y;
      setStart(null);
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 2) onSwipe(dx < 0 ? "left" : "right");
    },
  };
}

