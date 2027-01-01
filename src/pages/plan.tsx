import { useMemo, useState } from "react";
import { Link } from "react-router";
import { AlertTriangle, Check, Percent, Plus, Scale, Trash2, Wallet, X } from "lucide-react";
import { Page } from "../components/shell";
import { Button, Modal, Note, Panel, Tile, cx, toast, useConfirm } from "../components/ui";
import { addRule, categoryList, deleteRule, editRule, setBudget, setCeiling } from "../lib/actions";
import { buildPlan } from "../lib/plan";
import { catEmoji, convert, money as fmtMoney, parseAmount } from "../lib/money";
import type { Rule } from "../lib/model";
import { useColl, useSettings } from "../lib/store";

/**
 * The plan. Budgets on their own are unrelated ceilings: nothing in them knows what you earn,
 * so nothing can tell you the set doesn't add up. This starts from income and insists on the
 * arithmetic — everything is promised, or something is unassigned, or you have promised more
 * than you have.
 */
export function PlanPage() {
  const s = useSettings();
  const rules = useColl("rules");
  const budgets = useColl("budgets");
  const bills = useColl("bills");
  const confirm = useConfirm();
  const [editing, setEditing] = useState<Rule | "new" | null>(null);
  const money = (v: number, opts?: { compact?: boolean }) => fmtMoney(v, s.base, opts);

  const income = useMemo(
    () => convert(Number(s.income) || 0, s.incomeCurrency || s.base, s.base, s.rates) ?? 0,
    [s.income, s.incomeCurrency, s.base, s.rates],
  );
  const p = useMemo(() => buildPlan({ income, rules, budgets, bills, base: s.base, rates: s.rates }),
    [income, rules, budgets, bills, s.base, s.rates]);

  const pct = (v: number) => `${(v * 100).toFixed(v * 100 < 10 ? 1 : 0)}%`;

  return (
    <Page wide>
      <header className="mb-4">
        <h1 className="text-3xl">The plan</h1>
        <p className="mt-1 text-[13px] text-muted">
          What the money is for, before it arrives. Shares move with your income; amounts don't.
        </p>
      </header>

      {p.verdict === "no-income" ? (
        <Note>
          <AlertTriangle size={14} className="mt-px shrink-0 text-warning" />
          <span>
            A plan needs to know what comes in. Set it under <Link to="/settings" className="underline">Settings → What comes in</Link>,
            and everything below starts working.
          </span>
        </Note>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            <Tile label="Comes in each month" value={money(income)} icon={<Wallet size={14} />} />
            <Tile label="Promised" value={money(p.planned)} hint={`${pct(p.shareUsed)} of what comes in`} />
            <Tile label="Set aside" value={money(p.savings)} hint={p.savings ? `${pct(p.income ? p.savings / p.income : 0)} of income` : "no savings rule yet"} />
            <Tile
              label={p.leftToAssign < 0 ? "Over by" : "Left to assign"}
              value={money(Math.abs(p.leftToAssign))}
              tone={p.verdict === "over" ? "danger" : undefined}
            />
          </div>

          <div className="mb-5">
            {p.verdict === "balanced" && (
              <Note tone="accent"><Check size={14} className="mt-px shrink-0" />
                <span>Balanced. Every naira has a job.</span>
              </Note>
            )}
            {p.verdict === "unassigned" && (
              <Note tone="accent"><Scale size={14} className="mt-px shrink-0" />
                <span>
                  {money(p.leftToAssign)} a month isn't promised to anything yet.
                  {p.balancingSavings != null && <> Saving {pct(p.balancingSavings)} instead would account for all of it.</>}
                </span>
              </Note>
            )}
            {p.verdict === "over" && (
              <Note tone="danger"><AlertTriangle size={14} className="mt-px shrink-0" />
                <span>
                  The plan promises {money(-p.leftToAssign)} a month more than comes in.
                  {p.balancingSavings != null
                    ? <> Dropping savings to {pct(p.balancingSavings)} would balance it; otherwise something has to give.</>
                    : <> Savings alone can't close this one — a category has to come down.</>}
                </span>
              </Note>
            )}
          </div>

          {(p.overCeiling.length > 0 || p.overCommitted.length > 0) && (
            <div className="mb-5 space-y-2">
              {p.overCeiling.length > 0 && (
                <Note>
                  <AlertTriangle size={14} className="mt-px shrink-0 text-warning" />
                  <span>
                    Over the ceiling you set: {p.overCeiling.map(c => `${c.label} (${money(c.planned, { compact: true })} of ${money(c.ceiling!, { compact: true })})`).join(", ")}.
                  </span>
                </Note>
              )}
              {p.overCommitted.length > 0 && (
                <Note tone="danger">
                  <AlertTriangle size={14} className="mt-px shrink-0" />
                  <span>
                    Bills alone already cost more than the budget allows in {p.overCommitted.map(c => c.label).join(", ")}.
                    Either the budget is too low or a bill doesn't belong there.
                  </span>
                </Note>
              )}
            </div>
          )}
        </>
      )}

      <Panel
        title="Promised first"
        className="mb-5"
        action={<Button size="sm" variant="ghost" onClick={() => setEditing("new")}><Plus size={14} /> Add a rule</Button>}
      >
        <p className="mb-3 text-[12px] text-muted">
          Shares of income taken off the top — a tithe, what goes to savings, a buffer for what nobody plans for.
          Kept as percentages, so a rise or a move in the rate carries them along without retyping.
        </p>
        {!rules.length ? (
          <p className="text-[13px] text-muted">Nothing yet. A tithe and a savings share are the usual two.</p>
        ) : (
          <ul className="divide-y divide-border">
            {rules.map(r => {
              const line = p.rules.find(x => x.key === r.id);
              return (
                <li key={r.id} className="flex items-center gap-3 py-2.5">
                  <span className={cx("grid size-8 shrink-0 place-items-center rounded-full text-[13px] font-medium",
                    r.kind === "savings" ? "bg-accent-soft text-accent-strong" : "bg-surface-2 text-muted")}>
                    {pct(r.percent)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px]">{r.name}</p>
                    <p className="truncate text-[11.5px] text-faint">
                      {r.kind === "savings" ? "set aside" : r.category ? `spent under ${r.category}` : "spent, no category"}
                      {r.note ? ` · ${r.note}` : ""}
                    </p>
                  </div>
                  <span className="shrink-0 text-[13px] font-medium tabular">{money(line?.planned ?? 0)}</span>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>Edit</Button>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      <Panel title="Category by category">
        <p className="mb-3 text-[12px] text-muted">
          What you plan to spend, and the most you're willing to let it be as a share of income.
          A ceiling moves when your income moves; the amount stays where you put it.
        </p>
        {!p.categories.length ? (
          <p className="text-[13px] text-muted">
            No categories planned yet. Set monthly limits under <Link to="/budgets" className="text-accent underline">Budgets</Link>,
            or add a bill and it'll appear here.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[32rem] text-[12.5px]">
              <thead>
                <tr className="text-left text-muted">
                  <th className="py-1.5 font-medium">Category</th>
                  <th className="font-medium">Planned</th>
                  <th className="font-medium">Share</th>
                  <th className="font-medium">Ceiling</th>
                  <th className="font-medium">Bills in it</th>
                </tr>
              </thead>
              <tbody>
                {p.categories.map(c => (
                  <tr key={c.key} className={cx("border-t border-border", c.overCommitted && "bg-danger/5")}>
                    <td className="py-1.5">
                      <span className="mr-1.5" aria-hidden>{catEmoji(c.label, "expense")}</span>{c.label}
                    </td>
                    <td className="tabular">
                      <input
                        key={`${c.key}:${c.planned}`}
                        defaultValue={c.planned ? String(c.planned) : ""}
                        inputMode="decimal"
                        aria-label={`Monthly plan for ${c.label}`}
                        placeholder="—"
                        onBlur={e => { const raw = e.target.value.trim(); setBudget(c.key, raw ? parseAmount(raw) : null); }}
                        onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                        className="h-8 w-28 rounded-lg border border-border bg-surface px-2 text-right tabular outline-none focus:border-accent"
                      />
                    </td>
                    <td className="tabular text-muted">{pct(c.share)}</td>
                    <td>
                      <span className="flex items-center gap-1">
                        <input
                          key={`${c.key}:ceil:${c.ceiling ?? ""}`}
                          defaultValue={c.ceiling != null && income > 0 ? String(Math.round((c.ceiling / income) * 1000) / 10) : ""}
                          inputMode="decimal"
                          aria-label={`Ceiling for ${c.label}, as a percentage of income`}
                          placeholder="—"
                          onBlur={e => {
                            const raw = e.target.value.trim();
                            const v = raw ? Number(raw) : null;
                            setCeiling(c.key, v != null && Number.isFinite(v) && v > 0 ? v / 100 : null);
                          }}
                          onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                          className="h-8 w-16 rounded-lg border border-border bg-surface px-2 text-right tabular outline-none focus:border-accent"
                        />
                        <Percent size={11} className="text-faint" />
                        {c.overCeiling && <AlertTriangle size={12} className="text-warning" />}
                      </span>
                    </td>
                    <td className={cx("tabular", c.overCommitted ? "font-medium text-danger" : "text-faint")}>
                      {c.committed ? money(c.committed, { compact: true }) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 border-t border-border pt-3 text-[11.5px] text-faint">
          A category with bills but no plan of its own counts at what its bills cost — money leaving is money
          leaving, whether or not it was budgeted. See the months ahead on the <Link to="/forecast" className="text-accent underline">forecast</Link>.
        </p>
      </Panel>

      <div className="mt-5 rounded-2xl border border-border bg-surface-2/50 px-4 py-3.5">
        <p className="text-[13px]">
          <b>Something extra came in?</b>{" "}
          <Link to="/split" className="text-accent underline">Split it</Link> — a gift or side work answers to
          these same shares, and the awkward part is deciding after it has already been spent.
        </p>
      </div>

      <RuleModal editing={editing} onClose={() => setEditing(null)} confirm={confirm} income={income} base={s.base} />
    </Page>
  );
}

function RuleModal({ editing, onClose, confirm, income, base }: {
  editing: Rule | "new" | null;
  onClose: () => void;
  confirm: ReturnType<typeof useConfirm>;
  income: number;
  base: string;
}) {
  return (
    <Modal open={!!editing} onClose={onClose} title={editing === "new" ? "Add a rule" : "Edit rule"}>
      {editing && (
        <RuleForm
          key={editing === "new" ? "new" : editing.id}
          rule={editing === "new" ? null : editing}
          onClose={onClose}
          confirm={confirm}
          income={income}
          base={base}
        />
      )}
    </Modal>
  );
}

function RuleForm({ rule, onClose, confirm, income, base }: {
  rule: Rule | null;
  onClose: () => void;
  confirm: ReturnType<typeof useConfirm>;
  income: number;
  base: string;
}) {
  const [name, setName] = useState(rule?.name ?? "");
  const [percent, setPercent] = useState(rule ? String(Math.round(rule.percent * 1000) / 10) : "");
  const [kind, setKind] = useState<Rule["kind"]>(rule?.kind ?? "spend");
  const [category, setCategory] = useState(rule?.category ?? "");
  const [note, setNote] = useState(rule?.note ?? "");
  const share = Number(percent) / 100;
  const amount = Number.isFinite(share) ? share * income : 0;

  const save = () => {
    if (!name.trim()) { toast("Give it a name, like Tithe or Savings", { tone: "error" }); return; }
    if (!Number.isFinite(share) || share <= 0) { toast("What share of income is it?", { tone: "error" }); return; }
    const row = { name: name.trim(), percent: share, kind, category: kind === "savings" ? null : category || null, note };
    if (rule) editRule(rule.id, row); else addRule(row);
    toast(rule ? "Rule saved" : `${name.trim()} added`);
    onClose();
  };

  return (
    <form onSubmit={e => { e.preventDefault(); save(); }} className="space-y-3">
      <input autoFocus value={name} onChange={e => setName(e.target.value)} aria-label="Name" className="field h-11"
        placeholder="Tithe, Savings, Buffer…" />
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[12px] font-medium text-muted">
          Share of income
          <span className="relative mt-1 flex items-center">
            <input value={percent} onChange={e => setPercent(e.target.value)} inputMode="decimal" aria-label="Share of income"
              className="field h-11 pr-7 tabular" placeholder="10" />
            <Percent size={13} className="absolute right-2.5 text-faint" />
          </span>
        </label>
        <label className="text-[12px] font-medium text-muted">
          What happens to it
          <select value={kind} onChange={e => setKind(e.target.value as Rule["kind"])} className="field mt-1 h-11">
            <option value="spend">Spent</option>
            <option value="savings">Set aside</option>
          </select>
        </label>
      </div>
      {kind === "spend" && (
        <label className="block text-[12px] font-medium text-muted">
          Under which category (optional)
          <select value={category} onChange={e => setCategory(e.target.value)} className="field mt-1 h-11">
            <option value="">no category</option>
            {categoryList("expense").map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <span className="mt-1 block text-[11px] font-normal text-faint">
            Choosing one keeps it from being counted twice: the category's own plan is taken to include it.
          </span>
        </label>
      )}
      <input value={note} onChange={e => setNote(e.target.value)} placeholder="Note (optional)" aria-label="Note" className="field h-11" />
      {amount > 0 && (
        <Note tone="accent"><span>{fmtMoney(amount, base)} a month at what you earn now.</span></Note>
      )}
      <div className="flex items-center gap-2 pt-1">
        {rule && (
          <Button
            type="button" variant="ghost" className="text-danger" aria-label="Delete this rule"
            onClick={async () => {
              if (await confirm({ title: `Delete ${rule.name}?`, ok: "Delete", danger: true })) {
                deleteRule(rule.id);
                toast("Rule deleted");
                onClose();
              }
            }}
          >
            <Trash2 size={14} />
          </Button>
        )}
        <span className="flex-1" />
        <Button type="button" variant="ghost" onClick={onClose}><X size={14} /> Cancel</Button>
        <Button type="submit" variant="primary">{rule ? "Save" : "Add"}</Button>
      </div>
    </form>
  );
}
