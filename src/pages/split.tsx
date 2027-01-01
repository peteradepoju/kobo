import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { AlertTriangle, Check, Gift, PiggyBank, Scale, Sparkles } from "lucide-react";
import { Page } from "../components/shell";
import { Button, Modal, Note, Panel, cx, toast } from "../components/ui";
import { Amount } from "../components/amount";
import { recordExtra } from "../lib/actions";
import { EXTRA_KINDS, splitExtra, type ExtraKind } from "../lib/split";
import { catEmoji, money as fmtMoney, parseAmount } from "../lib/money";
import { useColl, useSettings } from "../lib/store";

/**
 * Money that wasn't planned for. It arrives outside every category, feels like a windfall, and
 * is gone before anything was decided. The plan already says what shares the money answers to;
 * this applies them the moment it lands, and says what is actually left to enjoy.
 */
export function SplitPage() {
  const s = useSettings();
  const rules = useColl("rules");
  const places = useColl("places").filter(p => !p.archived);
  const nav = useNavigate();

  const [raw, setRaw] = useState("");
  const [kind, setKind] = useState<ExtraKind>("gift");
  const [note, setNote] = useState("");
  // null means "not chosen yet", which is different from deliberately choosing to move nothing.
  const [chosen, setChosen] = useState<string | null>(null);
  const placeId = chosen ?? places[0]?.id ?? "";
  const [off, setOff] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);

  const amount = parseAmount(raw) ?? 0;
  const money = (v: number) => fmtMoney(v, s.base);
  const on = rules.filter(r => !off.includes(r.id)).map(r => r.id);
  const pct = (v: number) => `${(v * 100).toFixed(Number.isInteger(v * 100) ? 0 : 1)}%`;

  const split = useMemo(() => splitExtra({
    amount, kind, rules, taxShare: s.taxShare, smallGift: s.smallGift, only: on,
  }), [amount, kind, rules, s.taxShare, s.smallGift, off.join(",")]);

  const savingsLines = split.lines.filter(l => l.kind === "savings");
  const needsPlace = (savingsLines.length > 0 || split.tax > 0) && !placeId;

  const record = () => {
    recordExtra(split, { placeId: placeId || null, note });
    toast(`${money(amount)} recorded and split`);
    nav("/transactions");
  };

  return (
    <Page>
      <header className="mb-4">
        <h1 className="text-3xl">Something extra came in</h1>
        <p className="mt-1 text-[13px] text-muted">
          A gift, side work, a bonus, a refund. Give it a job before it disappears.
        </p>
      </header>

      <Panel className="mb-4">
        <Amount raw={raw} setRaw={setRaw} currency={s.base} tone="income" label="How much came in" autoFocus />
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {EXTRA_KINDS.map(k => (
            <button
              key={k.value} type="button" onClick={() => setKind(k.value)}
              aria-pressed={kind === k.value}
              className={cx("rounded-xl border px-3 py-2.5 text-left transition",
                kind === k.value ? "border-accent bg-accent-soft" : "border-border hover:bg-surface-2")}
            >
              <span className="block text-[13.5px] font-medium">{k.label}</span>
              <span className="block text-[11.5px] text-faint">
                {k.hint}{k.taxable ? " · tax comes off" : ""}
              </span>
            </button>
          ))}
        </div>
        <input
          value={note} onChange={e => setNote(e.target.value)} aria-label="What was it"
          placeholder="What was it? (optional)" className="field mt-3 h-11"
        />
      </Panel>

      {amount > 0 && (
        <Panel title="What it owes" className="mb-4">
          {split.small ? (
            <Note tone="accent">
              <Gift size={14} className="mt-px shrink-0" />
              <span>
                Under your {money(s.smallGift)} limit, so it's simply yours. Nothing to split,
                nothing to feel bad about.
              </span>
            </Note>
          ) : !rules.length && !split.tax ? (
            <Note>
              <Scale size={14} className="mt-px shrink-0 text-warning" />
              <span>
                No rules to apply yet. Set a tithe or a savings share on <Link to="/plan" className="underline">the plan</Link> and
                they'll apply here too.
              </span>
            </Note>
          ) : (
            <>
              <ul className="divide-y divide-border">
                {split.tax > 0 && (
                  <li className="flex items-center gap-3 py-2.5">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-[12px] font-medium text-muted">
                      {pct(s.taxShare)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13.5px]">Tax set aside</p>
                      <p className="text-[11.5px] text-faint">Owed on money you earned, so it comes off first</p>
                    </div>
                    <span className="text-[13px] font-medium tabular">{money(split.tax)}</span>
                  </li>
                )}
                {rules.map(r => {
                  const line = split.lines.find(l => l.id === r.id);
                  const skipped = off.includes(r.id);
                  return (
                    <li key={r.id} className={cx("flex items-center gap-3 py-2.5", skipped && "opacity-45")}>
                      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2 text-[12px] font-medium text-muted">
                        {pct(r.percent)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px]">
                          {r.kind === "spend" && r.category ? <span className="mr-1" aria-hidden>{catEmoji(r.category, "expense")}</span> : null}
                          {r.name}
                        </p>
                        <p className="truncate text-[11.5px] text-faint">
                          {r.kind === "savings" ? "into your savings" : r.category ? `out, under ${r.category}` : "out"}
                        </p>
                      </div>
                      <span className="text-[13px] font-medium tabular">{money(line?.amount ?? 0)}</span>
                      <Button
                        size="sm" variant="ghost"
                        onClick={() => setOff(o => skipped ? o.filter(x => x !== r.id) : [...o, r.id])}
                        aria-label={skipped ? `Apply ${r.name}` : `Skip ${r.name} this time`}
                      >
                        {skipped ? "Apply" : "Skip"}
                      </Button>
                    </li>
                  );
                })}
              </ul>

              <div className={cx("mt-3 flex items-baseline justify-between border-t pt-3",
                split.overPromised ? "border-danger/40" : "border-border")}>
                <span className="text-[13px] text-muted">Yours to spend</span>
                <span className={cx("text-2xl", split.keep < 0 && "text-danger")}>{money(split.keep)}</span>
              </div>

              {split.overPromised && (
                <div className="mt-3"><Note tone="danger">
                  <AlertTriangle size={14} className="mt-px shrink-0" />
                  <span>
                    Your rules promise {money(split.promised)} out of {money(split.amount)} — more than arrived.
                    Skip one this time, or lower a share on the plan.
                  </span>
                </Note></div>
              )}
            </>
          )}
        </Panel>
      )}

      {amount > 0 && !split.small && (savingsLines.length > 0 || split.tax > 0) && (
        <Panel title="Where the set-aside money goes" className="mb-4">
          {!places.length ? (
            <Note>
              <PiggyBank size={14} className="mt-px shrink-0 text-warning" />
              <span>
                You have no savings place yet. Add one under <Link to="/savings" className="underline">Savings</Link> and
                the saved part can go straight into it — otherwise it'll be counted as yours to spend.
              </span>
            </Note>
          ) : (
            <select value={placeId} onChange={e => setChosen(e.target.value)} aria-label="Savings place" className="field h-11">
              <option value="">don't move it anywhere</option>
              {places.map(pl => <option key={pl.id} value={pl.id}>{pl.name}</option>)}
            </select>
          )}
        </Panel>
      )}

      <div className="flex items-center gap-2">
        <Button
          variant="primary" disabled={amount <= 0}
          onClick={() => setConfirming(true)}
        >
          <Check size={16} /> Record it
        </Button>
        {amount > 0 && !split.small && split.lines.length > 0 && (
          <p className="text-[12px] text-faint">
            {split.lines.length + (split.tax > 0 ? 1 : 0) + 1} entries will be written
          </p>
        )}
      </div>

      <Modal open={confirming} onClose={() => setConfirming(false)} title="Record this?">
        <p className="text-[13.5px] text-muted">
          {money(amount)} comes in{note ? ` (${note})` : ""}.
          {split.small
            ? " Nothing is split — it's yours."
            : <> {money(split.promised)} is promised out of it, leaving {money(split.keep)} yours to spend.</>}
        </p>
        {needsPlace && (
          <div className="mt-3"><Note>
            <Sparkles size={14} className="mt-px shrink-0 text-warning" />
            <span>
              Nowhere chosen for the set-aside money, so it stays in your balance and only the
              spending shares are recorded.
            </span>
          </Note></div>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
          <Button variant="primary" onClick={() => { setConfirming(false); record(); }}>Record it</Button>
        </div>
      </Modal>
    </Page>
  );
}
