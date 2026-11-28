import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { AlertTriangle, ChevronRight, HandCoins, Lightbulb, Pencil, PiggyBank, Repeat, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { Page } from "../components/shell";
import { PhoneOverview } from "./overview-phone";
import { Bars, CategoryBars } from "../components/charts";
import { Button, Modal, MonthNav, Note, Panel, Tile, cx, toast, useIsMobile } from "../components/ui";
import { Amount } from "../components/amount";
import { balance, insights, owing, savingsTotal, summarize } from "../lib/compute";
import { monthsBack } from "../lib/compute";
import { missed, monthlyCost, nextDue } from "../lib/bill-math";
import { daysInMonth, monthLabel, niceDay, plainDay, shiftMonth, thisMonth, today as todayFn } from "../lib/dates";
import { catEmoji, money as fmtMoney, parseAmount } from "../lib/money";
import { setSettings, useColl, useSettings } from "../lib/store";
import { editTx } from "../lib/ui-state";

export function OverviewPage() {
  // A phone is held in one hand for ten seconds: it gets a glance, not a page of charts.
  const mobile = useIsMobile();
  if (mobile) return <PhoneOverview />;
  return <WideOverview />;
}

function WideOverview() {
  const [month, setMonth] = useState(thisMonth());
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
  const trend = useMemo(() => monthsBack(month, 6, tx, places, entries, s.base, s.rates), [month, tx, places, entries, s.base, s.rates]);
  const lines = useMemo(() => insights(now, prev, budgets, v => money(v), today), [now, prev, budgets, s.base, today]); // eslint-disable-line react-hooks/exhaustive-deps

  const [editOpening, setEditOpening] = useState(false);
  const leftOver = now.income - now.expense - Math.max(0, now.saved);
  const rate = now.income > 0 ? Math.round((Math.max(0, now.saved) / now.income) * 100) : null;
  const cats = [...now.byCategory].sort((a, b) => b[1] - a[1]);
  const days = useMemo(() => Array.from({ length: daysInMonth(month) }, (_, i) => {
    const day = `${month}-${String(i + 1).padStart(2, "0")}`;
    return { label: `${i + 1} ${monthLabel(month, true)}`, short: String(i + 1), values: [Math.round(now.byDay.get(day) ?? 0)] };
  }), [month, now]);
  const biggest = [...now.tx]
    .filter(t => t.kind === "expense")
    .sort((a, b) => Number(b.amount) - Number(a.amount))
    .slice(0, 5);
  const dueBills = bills.filter(b => !b.archived).map(b => ({ bill: b, next: nextDue(b, today), late: missed(b, today).length })).filter(x => x.next);
  const lateBills = dueBills.filter(x => x.late > 0);
  const empty = !now.tx.length && !now.saved;

  return (
    <Page>
      <MonthNav month={month} onChange={setMonth} label={monthLabel(month)}
        right={month !== thisMonth() ? <Button size="sm" variant="ghost" onClick={() => setMonth(thisMonth())}>This month</Button> : null} />

      <div className="mb-5 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        <Tile label="Money in" value={money(now.income)} icon={<TrendingUp size={14} className="text-success" />}
          hint={now.borrowed > 0 ? `${money(now.borrowed)} of it borrowed` : undefined} />
        <Tile label="Money out" value={money(now.expense)} icon={<TrendingDown size={14} className="text-danger" />}
          hint={prev.expense ? `${Math.abs(Math.round(((now.expense - prev.expense) / prev.expense) * 100))}% ${now.expense >= prev.expense ? "more" : "less"} than last month` : undefined} />
        <Tile label="Into savings" value={money(now.saved)} icon={<PiggyBank size={14} />} hint={rate !== null ? `${rate}% of money in` : undefined} />
        <Tile label="Left over" value={money(leftOver)} tone={leftOver < 0 ? "danger" : undefined} hint={leftOver < 0 ? "More went out than came in" : undefined} />
      </div>

      {/* What you can actually spend, across every month, not just this one. */}
      <div className="card mb-5 overflow-hidden">
        <div className="p-4 sm:p-5">
          <p className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
            <Wallet size={14} className="text-accent" /> Available
            <span className="rounded-full bg-surface-2 px-1.5 py-px text-[10px] text-faint">all time</span>
          </p>
          <p className={cx("mt-1 text-[30px] font-semibold leading-tight tabular sm:text-[34px]", bal.available < 0 && "text-danger")}>{money(bal.available)}</p>
          <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-muted tabular">
            {bal.start !== 0 && <span>Started with {money(bal.start)}</span>}
            <span className="text-success">+{money(bal.income)} in</span>
            <span>−{money(bal.expense)} out</span>
            {bal.toSavings !== 0 && <span>{bal.toSavings > 0 ? "−" : "+"}{money(Math.abs(bal.toSavings))} {bal.toSavings > 0 ? "to" : "from"} savings</span>}
          </p>
          {owed.owe > 0 && (
            <p className="mt-2 rounded-xl bg-surface-2/70 px-2.5 py-1.5 text-[12.5px]">
              After what you owe ({money(owed.owe)}):{" "}
              <b className={cx("tabular", bal.available - owed.owe < 0 && "text-danger")}>{money(bal.available - owed.owe)}</b>
            </p>
          )}
          <button onClick={() => setEditOpening(true)} className="mt-2 flex items-center gap-1 text-[12px] font-medium text-accent">
            <Pencil size={12} /> {s.opening ? "Change the starting balance" : "Had money before Kobo? Set a starting balance"}
          </button>
        </div>
        <Link to="/savings" className="flex items-center gap-3 border-t border-border bg-surface-2/40 px-4 py-3 hover:bg-surface-2 sm:px-5">
          <PiggyBank size={18} className="shrink-0 text-accent" />
          <span className="flex-1 text-[13px] text-muted">In savings <b className="ml-1 text-fg tabular">{money(saved.total)}</b></span>
          <span className="text-[12px] text-accent">{places.filter(p => !p.archived).length} place{places.filter(p => !p.archived).length === 1 ? "" : "s"}</span>
          <ChevronRight size={15} className="text-accent" />
        </Link>
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-2">
        {(owed.count > 0 || owed.owed > 0) && <OwingCard owed={owed} base={s.base} />}
        {dueBills.length > 0 && (
          <Link to="/bills" className={cx("card flex items-center gap-3 p-4 hover:shadow-soft", lateBills.length > 0 && "border-danger/40 bg-danger/5")}>
            <Repeat size={20} className={cx("shrink-0", lateBills.length ? "text-danger" : "text-accent")} />
            <div className="min-w-0 flex-1">
              <p className="text-[12px] text-muted">{lateBills.length ? `${lateBills.length} bill${lateBills.length === 1 ? "" : "s"} past due` : "Next bill"}</p>
              <p className="truncate text-[15px] font-semibold">
                {dueBills[0].bill.name} · {fmtMoney(Number(dueBills[0].bill.amount), dueBills[0].bill.currency)}
              </p>
              <p className={cx("truncate text-[11.5px]", dueBills[0].next!.overdue ? "text-danger" : "text-faint")}>
                {dueBills[0].next!.overdue ? "was due " : "due "}{niceDay(dueBills[0].next!.due, today)} · {money(bills.filter(b => !b.archived).reduce((a, b) => a + monthlyCost(b), 0))} a month in all
              </p>
            </div>
            <ChevronRight size={16} className="shrink-0 text-accent" />
          </Link>
        )}
      </div>

      {now.missing > 0 && (
        <div className="mb-5">
          <Note>
            <AlertTriangle size={14} className="mt-px shrink-0 text-warning" />
            <span>{now.missing} {now.missing === 1 ? "entry is" : "entries are"} in a currency with no exchange rate, so they aren't counted. <Link to="/settings" className="underline">Set the rate</Link>.</span>
          </Note>
        </div>
      )}

      {lines.length > 0 && (
        <Panel className="mb-5">
          <ul className="space-y-1.5">
            {lines.map((t, i) => (
              <li key={i} className="flex gap-2 text-[13px]"><Lightbulb size={14} className="mt-0.5 shrink-0 text-accent" /> {t}</li>
            ))}
          </ul>
        </Panel>
      )}

      {empty ? (
        <div className="rounded-2xl border border-dashed border-border-strong p-8 text-center text-[13px] text-muted">
          Nothing recorded for {monthLabel(month)} yet. Add what you spend as you spend it — type “5k” for ₦5,000 — and your income when it lands.
        </div>
      ) : (
        <div className="space-y-5">
          {cats.length > 0 && (
            <Panel title="Where it went">
              <CategoryBars
                rows={cats.map(([label, value]) => ({ label, value, emoji: catEmoji(label, "expense") }))}
                total={now.expense}
                fmt={v => money(v)}
                limitOf={label => { const b = budgets.find(x => x.category === label); return b ? Number(b.amount) : undefined; }}
              />
            </Panel>
          )}
          {now.expense > 0 && (
            <Panel title={`Day by day · ${monthLabel(month)}`}>
              <Bars data={days} series={["Money out"]} fmt={v => money(v)} labelEvery={5} />
            </Panel>
          )}
          {trend.some(m => m.income || m.expense || m.saved) && (
            <Panel title="The last six months">
              <Bars
                data={trend.map(m => ({
                  label: monthLabel(m.month),
                  short: monthLabel(m.month, true).split(" ")[0],
                  values: [Math.round(m.income), Math.round(m.expense), Math.round(Math.max(0, m.saved))],
                }))}
                series={["Money in", "Money out", "Saved"]}
                fmt={v => money(v)}
                height={200}
              />
              {/* The same figures in words, for anyone who can't hover over a chart. */}
              <details className="mt-3">
                <summary className="cursor-pointer text-[12px] text-muted">The figures</summary>
                <table className="mt-2 w-full text-[12px] tabular">
                  <thead><tr className="text-left text-muted"><th className="py-1 font-medium">Month</th><th className="font-medium">In</th><th className="font-medium">Out</th><th className="font-medium">Saved</th></tr></thead>
                  <tbody>
                    {trend.map(m => (
                      <tr key={m.month} className="border-t border-border">
                        <td className="py-1">{monthLabel(m.month, true)}</td>
                        <td>{money(m.income, { compact: true })}</td>
                        <td>{money(m.expense, { compact: true })}</td>
                        <td>{money(Math.max(0, m.saved), { compact: true })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </Panel>
          )}
          {biggest.length > 0 && (
            <Panel title="Biggest this month">
              <ul className="divide-y divide-border">
                {biggest.map(t => (
                  <li key={t.id}>
                    <button onClick={() => editTx(t.id)} className="flex w-full items-center gap-3 py-2 text-left text-[13px] hover:bg-surface-2">
                      <span aria-hidden>{catEmoji(t.category, "expense")}</span>
                      <span className="min-w-0 flex-1 truncate">
                        {t.note || t.category}<span className="ml-2 text-[11px] text-faint">{plainDay(t.day)}</span>
                      </span>
                      <span className="font-medium tabular">{fmtMoney(Number(t.amount), t.currency)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      )}

      <OpeningModal open={editOpening} onClose={() => setEditOpening(false)} />
    </Page>
  );
}

function OwingCard({ owed, base }: { owed: ReturnType<typeof owing>; base: string }) {
  const nav = useNavigate();
  const next = owed.next;
  const parts = [
    owed.oweLoans > 0 && `${fmtMoney(owed.oweLoans, base, { compact: true })} on loans`,
    owed.oweOther > 0 && `${fmtMoney(owed.oweOther, base, { compact: true })} other`,
  ].filter(Boolean) as string[];
  return (
    <button onClick={() => nav("/loans")} className={cx("card flex items-center gap-3 p-4 text-left hover:shadow-soft", owed.overdue && "border-danger/40 bg-danger/5")}>
      <HandCoins size={20} className={cx("shrink-0", owed.overdue ? "text-danger" : "text-accent")} />
      <div className="min-w-0 flex-1">
        <p className="text-[12px] text-muted">You owe</p>
        <p className="text-[19px] font-semibold tabular">{fmtMoney(owed.owe, base)}</p>
        {parts.length > 0 && <p className="truncate text-[11.5px] text-muted">{parts.join(" · ")}</p>}
        {next?.state.next && (
          <p className={cx("truncate text-[11.5px]", next.state.next.status === "overdue" ? "text-danger" : "text-faint")}>
            Next: {fmtMoney(next.state.next.amount - next.state.next.paid, next.loan.currency)} to {next.loan.counterparty}
            {next.state.next.due ? `, ${next.state.next.status === "overdue" ? "overdue since" : "due"} ${plainDay(next.state.next.due)}` : ""}
          </p>
        )}
        {owed.owed > 0 && <p className="truncate text-[11.5px] text-success">Owed to you: {fmtMoney(owed.owed, base)}</p>}
      </div>
      <ChevronRight size={16} className="shrink-0 text-accent" />
    </button>
  );
}

function OpeningModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useSettings();
  const [raw, setRaw] = useState(s.opening ? String(s.opening) : "");
  return (
    <Modal open={open} onClose={onClose} title="Starting balance">
      <p className="mb-3 text-[13px] text-muted">
        The money you had in your accounts and your pocket — not your savings — before you started recording here. It's added to what you have available.
      </p>
      <form onSubmit={e => { e.preventDefault(); const v = parseAmount(raw); setSettings({ opening: v ?? 0 }); toast(v ? `Starting balance ${fmtMoney(v, s.base)}` : "Starting balance removed"); onClose(); }}>
        <Amount raw={raw} setRaw={setRaw} currency={s.base} autoFocus />
        <div className="mt-4 flex justify-end gap-2">
          {s.opening ? <Button type="button" variant="ghost" onClick={() => { setSettings({ opening: 0 }); onClose(); }}>Remove</Button> : null}
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary">Save</Button>
        </div>
      </form>
    </Modal>
  );
}
