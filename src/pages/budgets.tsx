import { useMemo, useState } from "react";
import { Link } from "react-router";
import { Page } from "../components/shell";
import { MonthNav, Note, Panel, Tile, cx } from "../components/ui";
import { categoryList, setBudget } from "../lib/actions";
import { summarize } from "../lib/compute";
import { monthLabel, thisMonth } from "../lib/dates";
import { catEmoji, money as fmtMoney, parseAmount } from "../lib/money";
import { useColl, useSettings } from "../lib/store";

/** A monthly limit per category. They repeat every month, so this is set once and watched. */
export function BudgetsPage() {
  const [month, setMonth] = useState(thisMonth());
  const s = useSettings();
  const budgets = useColl("budgets");
  const tx = useColl("transactions");
  const places = useColl("places");
  const entries = useColl("entries");
  const money = (v: number, opts?: { compact?: boolean }) => fmtMoney(v, s.base, opts);
  const now = useMemo(() => summarize(month, tx, places, entries, s.base, s.rates), [month, tx, places, entries, s.base, s.rates]);

  const total = budgets.reduce((a, b) => a + Number(b.amount), 0);
  const spentInBudgeted = budgets.reduce((a, b) => a + (now.byCategory.get(b.category) ?? 0), 0);
  const rows = [...categoryList("expense"), ...budgets.map(b => b.category).filter(c => !categoryList("expense").includes(c))];

  return (
    <Page>
      <MonthNav month={month} onChange={setMonth} label={monthLabel(month)} />
      <div className="mb-4 grid grid-cols-3 gap-2.5 sm:gap-3">
        <Tile label="Budgeted" value={money(total)} />
        <Tile label="Spent of it" value={money(spentInBudgeted)} />
        <Tile label="Still to spend" value={money(total - spentInBudgeted)} tone={total - spentInBudgeted < 0 ? "danger" : undefined} />
      </div>

      {now.income > 0 && total > now.income && (
        <div className="mb-4">
          <Note>Your budgets add up to more than came in this month ({money(now.income)}).</Note>
        </div>
      )}

      <Panel title={`Limit a month, in ${s.base}`}>
        <p className="mb-3 text-[12px] text-muted">
          Leave a category empty for no limit. Amounts can be typed as 50k or 1.2m.
          To see these against what you earn — and whether they add up — open <Link to="/plan" className="text-accent underline">the plan</Link>.
        </p>
        <ul className="divide-y divide-border">
          {rows.map(c => {
            const b = budgets.find(x => x.category === c);
            const limit = b ? Number(b.amount) : 0;
            const spent = now.byCategory.get(c) ?? 0;
            const pct = limit ? Math.min(100, (spent / limit) * 100) : 0;
            return (
              <li key={c} className="flex items-center gap-3 py-2">
                <span className="w-6 text-center" aria-hidden>{catEmoji(c, "expense")}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px]">{c}</p>
                  {limit > 0 ? (
                    <div className="mt-1 flex items-center gap-2">
                      <div className="h-1.5 flex-1 rounded-full bg-surface-2">
                        <div className={cx("h-full rounded-full", spent > limit ? "bg-danger" : pct > 80 ? "bg-warning" : "bg-success")} style={{ width: `${pct}%` }} />
                      </div>
                      <span className="w-28 text-right text-[11px] text-muted tabular">
                        {money(spent, { compact: true })} of {money(limit, { compact: true })}
                      </span>
                    </div>
                  ) : spent > 0 ? (
                    <p className="text-[11px] text-faint">{money(spent)} spent, no limit set</p>
                  ) : null}
                </div>
                <input
                  key={`${c}:${limit}`}
                  defaultValue={limit ? String(limit) : ""}
                  inputMode="decimal"
                  placeholder="No limit"
                  aria-label={`Monthly limit for ${c}`}
                  onBlur={e => {
                    const raw = e.target.value.trim();
                    setBudget(c, raw ? parseAmount(raw) : null);
                  }}
                  onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                  className="h-9 w-28 rounded-lg border border-border bg-surface px-2 text-right text-[13px] tabular outline-none focus:border-accent"
                />
              </li>
            );
          })}
        </ul>
      </Panel>
    </Page>
  );
}
