import { useMemo, useState } from "react";
import { Download, Loader2, Printer, Sparkles } from "lucide-react";
import { Page } from "../components/shell";
import { Bars, CategoryBars, Line } from "../components/charts";
import { Button, MonthNav, Panel, Segmented, Tile, cx, toast } from "../components/ui";
import { monthWriteup } from "../lib/ai";
import { aiReady } from "../lib/ai";
import { aiMessage } from "../lib/gemini";
import { balance, monthsBack, owing, savingsTotal, summarize } from "../lib/compute";
import { monthLabel, monthOf, shiftMonth, thisMonth, today as todayFn } from "../lib/dates";
import { transactionsCsv } from "../lib/io";
import { catEmoji, money as fmtMoney } from "../lib/money";
import { useColl, useSettings } from "../lib/store";

/** The longer view: how the months compare, where the money goes over time, and what you're worth. */
export function ReportsPage() {
  const s = useSettings();
  const tx = useColl("transactions");
  const places = useColl("places");
  const entries = useColl("entries");
  const loans = useColl("loans");
  const payments = useColl("payments");
  const [month, setMonth] = useState(thisMonth());
  const [span, setSpan] = useState<"6" | "12">("6");
  const [writeup, setWriteup] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const today = todayFn();
  const money = (v: number, opts?: { compact?: boolean }) => fmtMoney(v, s.base, opts);

  const months = useMemo(() => monthsBack(month, Number(span), tx, places, entries, s.base, s.rates), [month, span, tx, places, entries, s.base, s.rates]);
  const now = months[months.length - 1];
  const prev = useMemo(() => summarize(shiftMonth(month, -1), tx, places, entries, s.base, s.rates), [month, tx, places, entries, s.base, s.rates]);
  const saved = useMemo(() => savingsTotal(places, entries, s.base, s.rates), [places, entries, s.base, s.rates]);
  const bal = useMemo(() => balance(tx, places, entries, s.base, s.rates, s.opening), [tx, places, entries, s.base, s.rates, s.opening]);
  const owed = useMemo(() => owing(loans, payments, s.base, s.rates, today), [loans, payments, s.base, s.rates, today]);

  const totals = months.reduce((a, m) => ({ income: a.income + m.income, expense: a.expense + m.expense, saved: a.saved + m.saved }), { income: 0, expense: 0, saved: 0 });
  const average = months.length ? totals.expense / months.length : 0;

  /** Spending by category across the whole span, not just one month. */
  const spanCats = useMemo(() => {
    const m = new Map<string, number>();
    for (const month of months) for (const [c, v] of month.byCategory) m.set(c, (m.get(c) ?? 0) + v);
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [months]);

  /**
   * What you're worth, month by month: available money plus savings minus what you owe. Only
   * today's figure is exact — earlier points use what is known now about savings and debts,
   * so the line shows the shape of things rather than a restated history.
   */
  const worth = useMemo(() => {
    const byMonth = new Map<string, number>();
    for (const m of months) byMonth.set(m.month, m.income - m.expense);
    let run = bal.available + saved.total - owed.owe;
    const pts: { x: string; y: number; label: string }[] = [];
    for (const m of [...months].reverse()) {
      pts.unshift({ x: m.month, y: Math.round(run), label: monthLabel(m.month, true) });
      run -= byMonth.get(m.month) ?? 0;
    }
    return pts;
  }, [months, bal.available, saved.total, owed.owe]);

  const ask = async () => {
    setBusy(true);
    try { setWriteup(await monthWriteup(now, prev)); }
    catch (e) { toast(aiMessage(e), { tone: "error" }); }
    finally { setBusy(false); }
  };

  const print = () => {
    document.body.dataset.print = "sheet";
    setTimeout(() => { window.print(); delete document.body.dataset.print; }, 50);
  };

  return (
    <Page wide>
      <MonthNav month={month} onChange={setMonth} label={`Up to ${monthLabel(month)}`}
        right={
          <div className="flex items-center gap-2">
            <Segmented value={span} onChange={setSpan} size="sm" options={[{ value: "6", label: "6 months" }, { value: "12", label: "12 months" }]} />
            <Button size="sm" variant="ghost" onClick={print} aria-label="Print or save as PDF"><Printer size={14} /></Button>
            <Button size="sm" variant="ghost" onClick={() => transactionsCsv(tx.filter(t => months.some(m => m.month === monthOf(t.day))), `${months[0].month}-to-${month}`)}>
              <Download size={14} /> CSV
            </Button>
          </div>
        }
      />

      <div className="print-sheet space-y-5">
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
          <Tile label={`In over ${span} months`} value={money(totals.income)} />
          <Tile label="Out" value={money(totals.expense)} hint={`${money(Math.round(average))} a month on average`} />
          <Tile label="Into savings" value={money(totals.saved)}
            hint={totals.income > 0 ? `${Math.round((Math.max(0, totals.saved) / totals.income) * 100)}% of money in` : undefined} />
          <Tile label="Worth today" value={money(bal.available + saved.total - owed.owe)}
            hint={`${money(saved.total, { compact: true })} saved − ${money(owed.owe, { compact: true })} owed`}
            tone={bal.available + saved.total - owed.owe < 0 ? "danger" : undefined} />
        </div>

        <Panel title="Month by month">
          <Bars
            data={months.map(m => ({
              label: monthLabel(m.month),
              short: monthLabel(m.month, true).split(" ")[0],
              values: [Math.round(m.income), Math.round(m.expense), Math.round(Math.max(0, m.saved))],
            }))}
            series={["Money in", "Money out", "Saved"]}
            fmt={v => money(v)}
            height={220}
            labelEvery={months.length > 8 ? 2 : 1}
          />
          <table className="mt-3 w-full text-[12px] tabular">
            <thead>
              <tr className="text-left text-muted">
                <th className="py-1 font-medium">Month</th><th className="font-medium">In</th><th className="font-medium">Out</th>
                <th className="font-medium">Saved</th><th className="font-medium">Left over</th>
              </tr>
            </thead>
            <tbody>
              {[...months].reverse().map(m => {
                const left = m.income - m.expense - Math.max(0, m.saved);
                return (
                  <tr key={m.month} className="border-t border-border">
                    <td className="py-1">{monthLabel(m.month, true)}</td>
                    <td>{money(m.income, { compact: true })}</td>
                    <td>{money(m.expense, { compact: true })}</td>
                    <td>{money(Math.max(0, m.saved), { compact: true })}</td>
                    <td className={cx(left < 0 && "text-danger")}>{money(left, { compact: true })}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>

        {spanCats.length > 0 && (
          <Panel title={`Where it went over ${span} months`}>
            <CategoryBars
              rows={spanCats.map(([label, value]) => ({ label, value, emoji: catEmoji(label, "expense") }))}
              total={totals.expense}
              fmt={v => money(v)}
            />
          </Panel>
        )}

        {worth.length > 1 && (
          <Panel title="What you're worth">
            <p className="mb-2 text-[12px] text-muted">
              Available money plus savings, minus what you owe. Today's figure is exact; the earlier months are worked backwards from it, so the line shows the direction rather than a restated history.
            </p>
            <Line points={worth} fmt={v => money(v)} label="What you're worth, month by month" />
          </Panel>
        )}

        <Panel title={`${monthLabel(month)} in words`} action={
          aiReady()
            ? <Button size="sm" variant="ghost" onClick={() => void ask()} disabled={busy}>
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} {writeup ? "Again" : "Write it up"}
              </Button>
            : null
        }>
          {writeup
            ? <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed">{writeup}</p>
            : <p className="text-[13px] text-muted">
                {aiReady()
                  ? "Your Gemini key can turn this month's figures into a few plain sentences. Nothing but the figures above is sent."
                  : "Add your own Gemini key under Settings → AI and Kobo can turn the month's figures into a few plain sentences."}
              </p>}
        </Panel>
      </div>
    </Page>
  );
}
