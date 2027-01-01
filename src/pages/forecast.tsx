import { useMemo, useState } from "react";
import { Link } from "react-router";
import { AlertTriangle, ArrowRight, CalendarClock, ChevronDown, TrendingDown, Wallet } from "lucide-react";
import { Page } from "../components/shell";
import { Line } from "../components/charts";
import { Button, Note, Panel, Segmented, Tile, cx, useIsMobile } from "../components/ui";
import { balance } from "../lib/compute";
import { monthLabel, plainDay, today as todayFn } from "../lib/dates";
import { forecast, type ForecastMonth } from "../lib/forecast";
import { money as fmtMoney } from "../lib/money";
import { useColl, useSettings } from "../lib/store";

/**
 * The months ahead. Everything else in Kobo looks backwards; this is the screen that answers
 * "will there be enough in May", which is the question the spreadsheet it replaces existed to
 * answer. It invents nothing: the bills and repayments are the ones already recorded, and
 * everyday spending is this person's own recent months.
 */
export function ForecastPage() {
  const s = useSettings();
  const mobile = useIsMobile();
  const tx = useColl("transactions");
  const places = useColl("places");
  const entries = useColl("entries");
  const bills = useColl("bills");
  const loans = useColl("loans");
  const payments = useColl("payments");
  const [span, setSpan] = useState<"6" | "12">(mobile ? "6" : "12");
  const [open, setOpen] = useState<string | null>(null);
  const today = todayFn();
  const money = (v: number, opts?: { compact?: boolean }) => fmtMoney(v, s.base, opts);

  const available = useMemo(() => balance(tx, places, entries, s.base, s.rates, s.opening).available,
    [tx, places, entries, s.base, s.rates, s.opening]);

  const f = useMemo(() => forecast({
    months: Number(span), today, available,
    settings: { base: s.base, rates: s.rates, income: s.income, incomeCurrency: s.incomeCurrency },
    bills, loans, payments, transactions: tx,
  }), [span, today, available, s.base, s.rates, s.income, s.incomeCurrency, bills, loans, payments, tx]);

  const points = f.months.map(m => ({ x: m.month, y: Math.round(m.closing), label: monthLabel(m.month, true) }));
  const surplus = (m: ForecastMonth) => m.income - m.out;

  return (
    <Page wide>
      <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl">The months ahead</h1>
          <p className="mt-1 text-[13px] text-muted">
            Your bills and repayments, projected from {money(available)} available today.
          </p>
        </div>
        <Segmented value={span} onChange={setSpan} size="sm"
          options={[{ value: "6", label: "6 months" }, { value: "12", label: "12 months" }]} />
      </header>

      {f.noIncome && (
        <div className="mb-4">
          <Note>
            <AlertTriangle size={14} className="mt-px shrink-0 text-warning" />
            <span>
              No monthly income is set, so this only shows money going out and the line can only fall.
              Add what comes in under <Link to="/settings" className="underline">Settings → What comes in</Link>.
            </span>
          </Note>
        </div>
      )}

      {f.shortfall && (
        <div className="mb-4">
          <Note tone="danger">
            <TrendingDown size={14} className="mt-px shrink-0" />
            <span>
              On this path you run out in <b>{monthLabel(f.shortfall.month)}</b>, ending at {money(f.shortfall.closing)}.
              {f.shortfall.due.length > 0 && <> The biggest thing due that month is {f.shortfall.due.slice().sort((a, b) => b.amount - a.amount)[0].name}.</>}
            </span>
          </Note>
        </div>
      )}

      <div className="mb-5 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        <Tile label="Available today" value={money(available)} icon={<Wallet size={14} />} />
        <Tile
          label="Hardest month"
          value={f.tightest ? monthLabel(f.tightest.month, true) : "—"}
          icon={<CalendarClock size={14} />}
          hint={f.tightest ? `${money(surplus(f.tightest))} left over` : undefined}
          tone={f.tightest && surplus(f.tightest) < 0 ? "danger" : undefined}
        />
        {f.lowest && f.lowest.month !== f.months[0].month ? (
          <Tile
            label="Lowest the balance gets"
            value={money(f.lowest.closing)}
            hint={`in ${monthLabel(f.lowest.month)}`}
            tone={f.lowest.closing < 0 ? "danger" : undefined}
          />
        ) : (
          <Tile
            label="Bills and repayments ahead"
            value={money(f.totalDue)}
            hint={`over ${span} months, whatever else you spend`}
          />
        )}
        <Tile
          label={`Ends ${monthLabel(f.months[f.months.length - 1]?.month ?? "", true)}`}
          value={money(f.months[f.months.length - 1]?.closing ?? 0)}
          tone={(f.months[f.months.length - 1]?.closing ?? 0) < 0 ? "danger" : undefined}
        />
      </div>

      <Panel title="What's left, month by month" className="mb-5">
        <Line points={points} fmt={v => money(v)} label="Projected balance at the end of each month" height={200} />
      </Panel>

      <Panel title="Month by month">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-[12.5px] tabular">
            <thead>
              <tr className="text-left text-muted">
                <th className="py-1.5 font-medium">Month</th>
                <th className="font-medium">In</th>
                <th className="font-medium">Bills</th>
                <th className="font-medium">Repayments</th>
                <th className="font-medium">Everyday</th>
                <th className="font-medium">Left over</th>
                <th className="font-medium">Balance</th>
              </tr>
            </thead>
            <tbody>
              {f.months.map(m => {
                const spare = surplus(m);
                const showing = open === m.month;
                return (
                  <tr key={m.month} className={cx("border-t border-border", m.closing < 0 && "bg-danger/5")}>
                    <td className="py-1.5">
                      {m.due.length > 0 ? (
                        <button onClick={() => setOpen(showing ? null : m.month)} className="flex items-center gap-1 text-left hover:text-accent">
                          {monthLabel(m.month, true)}
                          <ChevronDown size={12} className={cx("transition-transform", showing && "rotate-180")} />
                        </button>
                      ) : monthLabel(m.month, true)}
                      {showing && (
                        <ul className="mb-1 mt-1.5 space-y-1">
                          {m.due.map(d => (
                            <li key={`${d.kind}:${d.id}:${d.due}`} className="flex items-baseline gap-2 text-[11.5px] text-muted">
                              <span className={cx("min-w-0 flex-1 truncate", d.overdue && "text-danger")}>
                                {d.overdue && <AlertTriangle size={10} className="mr-0.5 inline" />}{d.name}
                              </span>
                              <span className="shrink-0 text-faint">{plainDay(d.due)}</span>
                              <span className="shrink-0">{money(d.amount, { compact: true })}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td>{m.income ? money(m.income, { compact: true }) : "—"}</td>
                    <td>{m.bills ? money(m.bills, { compact: true }) : "—"}</td>
                    <td>{m.repayments ? money(m.repayments, { compact: true }) : "—"}</td>
                    <td className="text-faint">{m.everyday ? money(m.everyday, { compact: true }) : "—"}</td>
                    <td className={cx(spare < 0 && "text-danger")}>{money(spare, { compact: true })}</td>
                    <td className={cx("font-medium", m.closing < 0 && "text-danger")}>{money(m.closing, { compact: true })}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-4 space-y-1.5 border-t border-border pt-3 text-[11.5px] text-faint">
          <p>
            <b>Everyday</b> is {f.basedOnMonths
              ? <>your own average over the last {f.basedOnMonths} month{f.basedOnMonths === 1 ? "" : "s"}, with bills and repayments taken out so nothing counts twice</>
              : <>nothing yet — there aren't enough finished months to average, so only bills and repayments are counted and the picture is kinder than real life</>}.
          </p>
          <p>Bills already missed are carried into this month, because they still have to be paid.</p>
          <p>Money you lent isn't counted as coming back: it's theirs to repay, and hoping isn't a plan.</p>
          <p>Saving into a fund isn't subtracted — the forecast follows cash, not what you've set aside for yourself.</p>
        </div>
      </Panel>

      <div className="mt-4 flex flex-wrap gap-2">
        <Link to="/bills"><Button variant="ghost">Bills <ArrowRight size={14} /></Button></Link>
        <Link to="/loans"><Button variant="ghost">Loans &amp; owing <ArrowRight size={14} /></Button></Link>
      </div>
    </Page>
  );
}
