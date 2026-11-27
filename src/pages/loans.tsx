import { useMemo, useState } from "react";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Bell, Check, ChevronLeft, HandCoins, Pencil, Receipt, Trash2 } from "lucide-react";
import { Page } from "../components/shell";
import { Button, Empty, Modal, Note, Panel, Tile, cx, toast, useConfirm } from "../components/ui";
import { Amount } from "../components/amount";
import { addLoan, addTransaction, categoryList, deleteLoan, deletePayment, payLoan } from "../lib/actions";
import { owing, paidOn } from "../lib/compute";
import { plainDay, today as todayFn } from "../lib/dates";
import { interestLabel, loanState } from "../lib/loan-math";
import { loansCsv } from "../lib/io";
import { CURRENCIES, LENDER_HINTS, OWE_HINTS, catEmoji, money as fmtMoney, parseAmount } from "../lib/money";
import type { Loan } from "../lib/model";
import { put, useColl, useSettings } from "../lib/store";

/**
 * Money borrowed (it comes in now and goes back out later, usually with interest), money
 * lent, and money owed that isn't a loan at all — the price agreed with the tailor, the
 * balance at the shop. They all behave the same way: something to pay off, in parts.
 */
export function LoansPage() {
  const s = useSettings();
  const loans = useColl("loans");
  const payments = useColl("payments");
  const today = todayFn();
  const o = useMemo(() => owing(loans, payments, s.base, s.rates, today), [loans, payments, s.base, s.rates, today]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [loanForm, setLoanForm] = useState<Loan | "new" | null>(null);
  const [oweForm, setOweForm] = useState<Loan | "new" | null>(null);
  const [closed, setClosed] = useState(false);
  const [filter, setFilter] = useState<"all" | "loan" | "owe">("all");

  const forms = (
    <>
      <LoanModal editing={loanForm} onClose={() => setLoanForm(null)} />
      <OweModal editing={oweForm} onClose={() => setOweForm(null)} />
    </>
  );
  const edit = (l: Loan) => (l.kind === "owe" ? setOweForm(l) : setLoanForm(l));
  const current = o.rows.find(r => r.loan.id === openId);
  if (current) return <Detail loan={current.loan} onBack={() => setOpenId(null)} onEdit={() => edit(current.loan)} form={forms} />;

  const shown = o.rows
    .filter(r => (closed ? r.loan.closed || r.state.done : !r.loan.closed && !r.state.done))
    .filter(r => filter === "all" || r.loan.kind === filter)
    .sort((a, b) => (a.state.next?.due || "9999").localeCompare(b.state.next?.due || "9999"));

  return (
    <Page>
      <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
        <Tile label="You owe" value={fmtMoney(o.owe, s.base)} tone={o.owe > 0 ? "danger" : undefined}
          hint={o.oweLoans > 0 && o.oweOther > 0 ? `${fmtMoney(o.oweLoans, s.base, { compact: true })} loans · ${fmtMoney(o.oweOther, s.base, { compact: true })} other` : undefined} />
        <Tile label="Owed to you" value={fmtMoney(o.owed, s.base)} tone={o.owed > 0 ? "success" : undefined} />
        <div className="card col-span-2 min-w-0 p-3 sm:col-span-1 sm:p-4">
          <p className="text-[12px] text-muted">Next to pay</p>
          {o.next?.state.next ? (
            <>
              <p className={cx("mt-1 truncate text-[17px] font-semibold tabular", o.next.state.next.status === "overdue" && "text-danger")}>
                {fmtMoney(o.next.state.next.amount - o.next.state.next.paid, o.next.loan.currency)}
              </p>
              <p className="truncate text-[11px] text-faint">
                {o.next.loan.counterparty}{o.next.state.next.due ? ` · ${o.next.state.next.status === "overdue" ? "overdue since " : ""}${plainDay(o.next.state.next.due)}` : ""}
              </p>
            </>
          ) : <p className="mt-1 text-[14px] text-faint">Nothing due</p>}
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2">
        <button onClick={() => setOweForm("new")} className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-accent px-3 text-[14px] font-semibold text-on-accent shadow-soft active:scale-[0.99]">
          <Receipt size={18} /> I owe someone
        </button>
        <button onClick={() => setLoanForm("new")} className="flex h-14 items-center justify-center gap-2 rounded-2xl border border-border bg-surface px-3 text-[14px] font-semibold active:scale-[0.99]">
          <HandCoins size={18} className="text-accent" /> Add a loan
        </button>
      </div>

      <div className="mb-4 flex items-center gap-1.5">
        {([["all", "All"], ["owe", "Owing"], ["loan", "Loans"]] as const).map(([k, label]) => (
          <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k}
            className={cx("h-8 rounded-full border px-3 text-[12.5px]", filter === k ? "border-accent bg-accent-soft font-medium text-accent-strong" : "border-border text-muted")}>
            {label}
          </button>
        ))}
        <span className="flex-1" />
        {loans.length > 0 && <Button size="sm" variant="ghost" onClick={loansCsv}>CSV</Button>}
        <Button size="sm" variant="ghost" onClick={() => setClosed(c => !c)}>{closed ? "Still owing" : "Settled"}</Button>
      </div>

      {!shown.length ? (
        <Empty
          title={closed ? "Nothing settled yet" : filter === "loan" ? "No loans" : "Nothing owed"}
          icon={<HandCoins size={28} />}
        >
          {filter === "loan"
            ? <>Record money you borrowed — bank, app, cooperative, family — or money you lent. Kobo works out the interest, the schedule and what's left.</>
            : <>Agreed a price with your tailor, mechanic or landlord and not paid yet? Put it under <b>I owe someone</b> and it counts in what you owe until it's cleared. Pay it in parts whenever.</>}
        </Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {shown.map(({ loan: l, state }) => {
            const pct = state.total ? Math.min(100, (state.paid / state.total) * 100) : 0;
            const owe = l.kind === "owe";
            const mine = l.direction === "borrowed";
            return (
              <button key={l.id} onClick={() => setOpenId(l.id)} className="card p-4 text-left transition-shadow hover:shadow-soft active:scale-[0.99]">
                <div className="flex items-center gap-2">
                  <span className={cx("grid size-9 shrink-0 place-items-center rounded-xl text-[17px]", mine ? "bg-danger/10 text-danger" : "bg-success/10 text-success")} aria-hidden>
                    {owe ? (l.category ? catEmoji(l.category, mine ? "expense" : "income") : "🧾") : mine ? <ArrowDownLeft size={17} /> : <ArrowUpRight size={17} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-semibold">{l.counterparty}</p>
                    <p className="truncate text-[11.5px] text-muted">
                      {owe
                        ? <>{mine ? "You owe" : "Owes you"} · {l.note || l.category || "agreed"}</>
                        : <>{mine ? "You borrowed" : "You lent"} {fmtMoney(Number(l.principal), l.currency)}{state.interest ? ` + ${fmtMoney(state.interest, l.currency)} interest` : ""}</>}
                    </p>
                  </div>
                  {state.overdue && !state.done && (
                    <span className="flex shrink-0 items-center gap-1 rounded-full bg-danger/10 px-2 py-0.5 text-[11px] font-medium text-danger"><AlertTriangle size={11} /> Overdue</span>
                  )}
                  {owe && !state.overdue && <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[10.5px] text-muted">not a loan</span>}
                </div>
                <div className="mt-3 h-2 rounded-full bg-surface-2">
                  <div className={cx("h-full rounded-full", mine ? "bg-accent" : "bg-success")} style={{ width: `${pct}%` }} />
                </div>
                <div className="mt-2 flex items-baseline justify-between gap-2 text-[12px]">
                  <span className="text-muted">
                    {state.done ? "Settled" : <>Left: <b className="text-fg tabular">{fmtMoney(state.remaining, l.currency)}</b>{state.paid > 0 && <span className="text-faint"> of {fmtMoney(state.total, l.currency, { compact: true })}</span>}</>}
                  </span>
                  {state.next && !state.done && (
                    <span className="truncate text-faint">
                      {state.next.due ? `${owe ? "due" : `${fmtMoney(state.next.amount - state.next.paid, l.currency, { compact: true })} ·`} ${plainDay(state.next.due)}` : "no date yet"}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
      {forms}
    </Page>
  );
}

function Detail({ loan: l, onBack, onEdit, form }: { loan: Loan; onBack: () => void; onEdit: () => void; form: React.ReactNode }) {
  const payments = useColl("payments");
  const confirm = useConfirm();
  const today = todayFn();
  const [paying, setPaying] = useState(false);
  const mine = payments.filter(p => p.loanId === l.id).sort((a, b) => b.day.localeCompare(a.day));
  const state = loanState(l, paidOn(payments, l.id), today);
  const borrowed = l.direction === "borrowed";
  const owe = l.kind === "owe";

  return (
    <Page>
      <button onClick={onBack} className="mb-4 flex items-center gap-1 text-[13px] text-muted hover:text-fg"><ChevronLeft size={15} /> Loans &amp; owing</button>
      <div className="card mb-4 p-5">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[12px] text-muted">{owe ? (borrowed ? "You owe" : "Owes you") : borrowed ? "Borrowed from" : "Lent to"}</p>
            <h1 className="truncate text-[21px] font-semibold">{l.counterparty}</h1>
            <p className="mt-0.5 text-[12px] text-faint">
              {owe ? `Agreed ${plainDay(l.startDate)}` : `Since ${plainDay(l.startDate)}`}
              {l.note ? ` · ${l.note}` : ""}{owe && l.category ? ` · ${l.category}` : ""}
            </p>
            {owe && (
              <p className={cx("mt-1 text-[12.5px] font-medium", state.overdue ? "text-danger" : "text-muted")}>
                {l.firstDue ? `${state.overdue ? "Was due" : "Due"} ${plainDay(l.firstDue)}` : "No date agreed"}
              </p>
            )}
          </div>
          <Button size="sm" variant="ghost" onClick={onEdit}><Pencil size={13} /> Edit</Button>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <Stat label={owe ? "Agreed" : borrowed ? "To pay back" : "To get back"} value={fmtMoney(state.total, l.currency)} />
          <Stat label="Paid" value={fmtMoney(state.paid, l.currency)} />
          <Stat label="Left" value={fmtMoney(state.remaining, l.currency)} strong />
        </div>

        {state.interest > 0 && (
          <div className="mt-3">
            <Note>
              <span>
                Interest: <b>{fmtMoney(state.interest, l.currency)}</b> on {fmtMoney(Number(l.principal), l.currency)} ({interestLabel(l)}).
                {borrowed ? " That's what this loan actually costs you." : ""}
              </span>
            </Note>
          </div>
        )}

        {!state.done && !l.closed && (
          <Button variant="primary" className="mt-4 h-11 w-full text-[15px]" onClick={() => setPaying(true)}>
            <HandCoins size={16} /> {owe ? (borrowed ? `Pay ${l.counterparty}` : "Record money received") : borrowed ? "Record a repayment" : "Record money received"}
          </Button>
        )}
        {(state.done || l.closed) && (
          <p className="mt-4 flex items-center justify-center gap-1.5 text-[13px] font-medium text-success">
            <Check size={15} /> {l.closed && !state.done ? "Closed" : "Fully paid"}
          </p>
        )}
      </div>

      {!owe && (
        <Panel title="The schedule" className="mb-4">
          <ul className="divide-y divide-border">
            {state.schedule.map((r, i) => (
              <li key={i} className="flex items-center gap-3 py-2.5 text-[13px]">
                <span className={cx("grid size-6 shrink-0 place-items-center rounded-full text-[11px]",
                  r.status === "paid" ? "bg-success text-white"
                    : r.status === "overdue" ? "bg-danger/15 text-danger"
                    : r.status === "part" ? "bg-warning/20 text-warning" : "bg-surface-2 text-muted")}>
                  {r.status === "paid" ? <Check size={12} /> : i + 1}
                </span>
                <span className="flex-1">
                  {plainDay(r.due)}
                  {r.status === "overdue" && <span className="ml-1.5 text-[11px] font-medium text-danger">overdue</span>}
                  {r.status === "part" && <span className="ml-1.5 text-[11px] text-warning">part paid</span>}
                </span>
                <span className="tabular">{fmtMoney(r.amount, l.currency)}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel title="Payments">
        {!mine.length ? <p className="text-[13px] text-muted">Nothing paid yet.</p> : (
          <ul className="divide-y divide-border">
            {mine.map(p => (
              <li key={p.id} className="group flex items-center gap-3 py-2.5 text-[13px]">
                <span className="flex-1">{plainDay(p.day)}{p.note && <span className="text-muted"> · {p.note}</span>}</span>
                <span className="font-medium tabular">{fmtMoney(Number(p.amount), l.currency)}</span>
                <button
                  aria-label="Delete this payment"
                  onClick={async () => {
                    if (await confirm({ title: "Delete this payment?", body: p.txId ? "Its money-out entry goes with it." : undefined, ok: "Delete", danger: true })) {
                      deletePayment(p);
                      toast("Payment deleted");
                    }
                  }}
                  className="text-faint opacity-60 hover:text-danger sm:opacity-0 sm:group-hover:opacity-100"
                >
                  <Trash2 size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <PaymentModal loan={l} open={paying} onClose={() => setPaying(false)}
        suggested={state.next ? Math.min(state.remaining, state.next.amount - state.next.paid) : state.remaining} />
      {form}
    </Page>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl bg-surface-2/60 px-2 py-2.5">
      <p className="text-[11px] text-muted">{label}</p>
      <p className={cx("truncate text-[14px] tabular", strong ? "font-bold" : "font-semibold")}>{value}</p>
    </div>
  );
}

function PaymentModal({ loan, open, onClose, suggested }: { loan: Loan; open: boolean; onClose: () => void; suggested: number }) {
  const borrowed = loan.direction === "borrowed";
  return (
    <Modal open={open} onClose={onClose} title={borrowed ? `${loan.kind === "owe" ? "Pay" : "Repayment to"} ${loan.counterparty}` : `Money from ${loan.counterparty}`}>
      {open && <PaymentForm loan={loan} onClose={onClose} suggested={suggested} />}
    </Modal>
  );
}

function PaymentForm({ loan, onClose, suggested }: { loan: Loan; onClose: () => void; suggested: number }) {
  const [raw, setRaw] = useState(String(Math.round(suggested * 100) / 100));
  const [day, setDay] = useState(todayFn());
  const [note, setNote] = useState("");
  const [toBudget, setToBudget] = useState(true);
  const value = parseAmount(raw);
  const borrowed = loan.direction === "borrowed";
  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        if (!value) { toast("Enter the amount", { tone: "error" }); return; }
        payLoan(loan, value, { day, note, toBudget });
        toast(`${fmtMoney(value, loan.currency)} recorded`, { sub: toBudget ? (borrowed ? "Added as money out" : "Added as money in") : undefined });
        onClose();
      }}
      className="space-y-3"
    >
      {loan.kind === "owe" && <p className="text-[12.5px] text-muted">Pay all of it or part of it; whatever is left stays under “You owe”.</p>}
      <Amount raw={raw} setRaw={setRaw} currency={loan.currency} autoFocus tone={borrowed ? "expense" : "income"} />
      <label className="block text-[12px] font-medium text-muted">
        Date paid
        <input type="date" required value={day} max={todayFn()} onChange={e => setDay(e.target.value)} className="field mt-1 h-11" />
      </label>
      <input value={note} onChange={e => setNote(e.target.value)} placeholder="Note (optional)" aria-label="Note" className="field h-11" />
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" checked={toBudget} onChange={e => setToBudget(e.target.checked)} className="size-4 accent-[var(--accent)]" />
        Also record it as {borrowed ? "money out" : "money in"}
      </label>
      <div className="flex gap-2 pt-1">
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        <span className="flex-1" />
        <Button type="submit" variant="primary" className="min-w-32">Save{value ? ` ${fmtMoney(value, loan.currency)}` : ""}</Button>
      </div>
    </form>
  );
}

// ── A loan ─────────────────────────────────────────────────────────────────

function LoanModal({ editing, onClose }: { editing: Loan | "new" | null; onClose: () => void }) {
  return (
    <Modal open={!!editing} onClose={onClose} title={editing === "new" ? "Add a loan" : "Edit loan"}>
      {editing && <LoanForm key={editing === "new" ? "new" : editing.id} loan={editing === "new" ? null : editing} onClose={onClose} />}
    </Modal>
  );
}

function LoanForm({ loan, onClose }: { loan: Loan | null; onClose: () => void }) {
  const s = useSettings();
  const confirm = useConfirm();
  const today = todayFn();
  const [direction, setDirection] = useState<Loan["direction"]>(loan?.direction ?? "borrowed");
  const [who, setWho] = useState(loan?.counterparty ?? "");
  const [raw, setRaw] = useState(loan ? String(Number(loan.principal)) : "");
  const [currency, setCurrency] = useState(loan?.currency ?? s.base);
  const [start, setStart] = useState(loan?.startDate ?? today);
  const [interestType, setInterestType] = useState<Loan["interestType"]>(loan?.interestType ?? "none");
  const [interestRaw, setInterestRaw] = useState(loan ? String(Number(loan.interestValue) || "") : "");
  const [frequency, setFrequency] = useState<Loan["frequency"]>(loan?.frequency ?? "monthly");
  const [count, setCount] = useState(String(loan?.installments ?? 3));
  const [firstDue, setFirstDue] = useState(loan?.firstDue ?? "");
  const [note, setNote] = useState(loan?.note ?? "");
  const [record, setRecord] = useState(!loan);
  const [remind, setRemind] = useState(loan?.remind ?? true);

  const principal = parseAmount(raw) ?? 0;
  const interestValue = interestType === "amount" ? parseAmount(interestRaw) ?? 0 : Number(interestRaw) || 0;
  const installments = frequency === "once" ? 1 : Math.max(1, Number(count) || 1);
  const preview = principal > 0
    ? loanState({ principal, interestType, interestValue, startDate: start, frequency, installments, firstDue: firstDue || null }, 0, today)
    : null;
  const borrowed = direction === "borrowed";

  const save = () => {
    if (!who.trim()) { toast(borrowed ? "Who did you borrow from?" : "Who did you lend to?", { tone: "error" }); return; }
    if (!principal) { toast("Enter the amount", { tone: "error" }); return; }
    const row = {
      direction, counterparty: who.trim(), principal, currency, interestType, interestValue,
      startDate: start, frequency, installments, firstDue: firstDue || null, note: note.trim() || null, remind,
    };
    if (loan) { put("loans", loan.id, row); toast("Loan saved"); onClose(); return; }
    const made = addLoan(row as never);
    if (record) {
      addTransaction({
        kind: borrowed ? "income" : "expense", amount: principal, currency,
        category: borrowed ? "Loan received" : "Loan given",
        method: borrowed ? null : "transfer", note: who.trim(), day: start, loanId: made.id,
      });
    }
    toast(borrowed ? `Borrowed ${fmtMoney(principal, currency)} from ${who.trim()}` : `Lent ${fmtMoney(principal, currency)} to ${who.trim()}`);
    onClose();
  };

  return (
    <form onSubmit={e => { e.preventDefault(); save(); }} className="space-y-4">
      <div className="flex rounded-xl bg-surface-2 p-1">
        {(["borrowed", "lent"] as const).map(d => (
          <button type="button" key={d} onClick={() => setDirection(d)}
            className={cx("flex-1 rounded-lg py-2 text-[14px] font-medium", direction === d ? "bg-surface shadow-soft" : "text-muted")}>
            {d === "borrowed" ? "I borrowed" : "I lent"}
          </button>
        ))}
      </div>

      <div>
        <input value={who} onChange={e => setWho(e.target.value)} aria-label="Who" className="field h-11"
          placeholder={borrowed ? "From who? e.g. GTBank, FairMoney, Uncle Tunde" : "To who? e.g. Chidi"} />
        {borrowed && !who && (
          <div className="mt-1.5 flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            {LENDER_HINTS.map(h => (
              <button type="button" key={h} onClick={() => setWho(h)} className="shrink-0 rounded-full border border-border px-2.5 py-1 text-[12px] text-muted">{h}</button>
            ))}
          </div>
        )}
      </div>

      <Amount raw={raw} setRaw={setRaw} currency={currency} onCurrency={setCurrency} label={borrowed ? "Amount borrowed" : "Amount lent"} />

      <label className="block text-[12px] font-medium text-muted">
        {borrowed ? "Date you got it" : "Date you gave it"}
        <input type="date" required value={start} max={today} onChange={e => setStart(e.target.value)} className="field mt-1 h-11" />
      </label>

      <div>
        <p className="mb-1.5 text-[12px] font-medium text-muted">Interest</p>
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-surface-2 p-1 text-[12px]">
          {([["none", "None"], ["monthlyPercent", "% a month"], ["totalPercent", "% flat"], ["amount", "Amount"]] as const).map(([k, label]) => (
            <button type="button" key={k} onClick={() => setInterestType(k)}
              className={cx("rounded-lg py-2", interestType === k ? "bg-surface font-medium shadow-soft" : "text-muted")}>{label}</button>
          ))}
        </div>
        {interestType !== "none" && (
          <input inputMode="decimal" value={interestRaw} onChange={e => setInterestRaw(e.target.value)} aria-label="Interest" className="field mt-2 h-11"
            placeholder={interestType === "monthlyPercent" ? "e.g. 5 (5% every month)" : interestType === "totalPercent" ? "e.g. 10 (10% of the amount)" : "Interest in all, e.g. 15k"} />
        )}
      </div>

      <div>
        <p className="mb-1.5 text-[12px] font-medium text-muted">{borrowed ? "How you'll pay it back" : "How they'll pay you back"}</p>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1 text-[12.5px]">
          {([["once", "All at once"], ["monthly", "Monthly"], ["weekly", "Weekly"]] as const).map(([k, label]) => (
            <button type="button" key={k} onClick={() => setFrequency(k)}
              className={cx("rounded-lg py-2", frequency === k ? "bg-surface font-medium shadow-soft" : "text-muted")}>{label}</button>
          ))}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {frequency !== "once" && (
            <label className="text-[12px] text-muted">
              How many payments
              <input inputMode="numeric" value={count} onChange={e => setCount(e.target.value.replace(/\D/g, ""))} className="field mt-1 h-11" />
            </label>
          )}
          <label className={cx("text-[12px] text-muted", frequency === "once" && "col-span-2")}>
            {frequency === "once" ? "Due date" : "First payment"}
            <input type="date" value={firstDue} min={start} onChange={e => setFirstDue(e.target.value)} className="field mt-1 h-11" />
          </label>
        </div>
      </div>

      {preview && (
        <Note tone="accent">
          <span>
            {borrowed ? "You'll pay back " : "You'll get back "}<b>{fmtMoney(preview.total, currency)}</b>
            {preview.interest > 0 && <> ({fmtMoney(preview.interest, currency)} of it interest)</>}:{" "}
            {preview.schedule.length === 1
              ? `once, on ${plainDay(preview.schedule[0].due)}`
              : `${fmtMoney(preview.each, currency)} × ${preview.schedule.length}, from ${plainDay(preview.schedule[0].due)}`}.
          </span>
        </Note>
      )}

      <input value={note} onChange={e => setNote(e.target.value)} placeholder="Note (optional): what it's for, the account, the agreement…" aria-label="Note" className="field h-11" />

      {!loan && (
        <label className="flex items-start gap-2 text-[13px]">
          <input type="checkbox" checked={record} onChange={e => setRecord(e.target.checked)} className="mt-0.5 size-4 accent-[var(--accent)]" />
          <span>Record {principal ? fmtMoney(principal, currency) : "it"} as {borrowed ? "money in, marked as borrowed" : "money out"}</span>
        </label>
      )}
      {borrowed && (
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={remind} onChange={e => setRemind(e.target.checked)} className="size-4 accent-[var(--accent)]" />
          <Bell size={13} className="text-muted" /> Remind me the day before each payment
        </label>
      )}

      <div className="flex items-center gap-2 pt-1">
        {loan && (
          <>
            <Button
              type="button" variant="ghost" className="text-danger" aria-label="Delete this loan"
              onClick={async () => {
                if (await confirm({ title: `Delete the ${loan.counterparty} loan?`, body: "Its payment history goes too. The entries it recorded stay in your history.", ok: "Delete", danger: true })) {
                  deleteLoan(loan.id);
                  toast("Loan deleted");
                  onClose();
                }
              }}
            >
              <Trash2 size={14} />
            </Button>
            <Button type="button" variant="ghost" onClick={() => { put("loans", loan.id, { closed: !loan.closed }); onClose(); }}>
              {loan.closed ? "Reopen" : "Close it"}
            </Button>
          </>
        )}
        <span className="flex-1" />
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary">{loan ? "Save" : "Add loan"}</Button>
      </div>
    </form>
  );
}

// ── Money owed that isn't a loan ───────────────────────────────────────────

function OweModal({ editing, onClose }: { editing: Loan | "new" | null; onClose: () => void }) {
  return (
    <Modal open={!!editing} onClose={onClose} title={editing === "new" ? "I owe someone" : "Edit"}>
      {editing && <OweForm key={editing === "new" ? "new" : editing.id} item={editing === "new" ? null : editing} onClose={onClose} />}
    </Modal>
  );
}

function OweForm({ item, onClose }: { item: Loan | null; onClose: () => void }) {
  const s = useSettings();
  const confirm = useConfirm();
  const today = todayFn();
  const [direction, setDirection] = useState<Loan["direction"]>(item?.direction ?? "borrowed");
  const [who, setWho] = useState(item?.counterparty ?? "");
  const [what, setWhat] = useState(item?.note ?? "");
  const [raw, setRaw] = useState(item ? String(Number(item.principal)) : "");
  const [currency, setCurrency] = useState(item?.currency ?? s.base);
  const [category, setCategory] = useState(item?.category ?? "");
  const [agreed, setAgreed] = useState(item?.startDate ?? today);
  const [due, setDue] = useState(item?.firstDue ?? "");
  const [deposit, setDeposit] = useState("");
  const [remind, setRemind] = useState(item?.remind ?? true);

  const mine = direction === "borrowed";
  const amount = parseAmount(raw) ?? 0;
  const paidNow = parseAmount(deposit) ?? 0;
  const cats = categoryList(mine ? "expense" : "income");

  const save = () => {
    if (!who.trim()) { toast(mine ? "Who do you owe?" : "Who owes you?", { tone: "error" }); return; }
    if (!amount) { toast("How much?", { tone: "error" }); return; }
    if (paidNow > amount) { toast("The part paid is more than the whole", { tone: "error" }); return; }
    const row = {
      kind: "owe" as const, direction, counterparty: who.trim(), principal: amount, currency,
      interestType: "none" as const, interestValue: 0, startDate: agreed, frequency: "once" as const,
      installments: 1, firstDue: due || null, note: what.trim() || null, category: category || null, remind: !!due && remind,
    };
    if (item) { put("loans", item.id, row); toast("Saved"); onClose(); return; }
    const made = addLoan(row as never);
    if (paidNow > 0) payLoan(made, paidNow, { day: agreed, note: "Part payment" });
    toast(mine ? `You owe ${who.trim()} ${fmtMoney(amount - paidNow, currency)}` : `${who.trim()} owes you ${fmtMoney(amount - paidNow, currency)}`);
    onClose();
  };

  return (
    <form onSubmit={e => { e.preventDefault(); save(); }} className="space-y-4">
      <p className="text-[12.5px] text-muted">
        Not a loan: a price you've agreed and haven't paid yet — the tailor, the mechanic, a rent balance. It counts in what you owe until it's cleared.
      </p>
      <div className="flex rounded-xl bg-surface-2 p-1">
        {(["borrowed", "lent"] as const).map(d => (
          <button type="button" key={d} onClick={() => { setDirection(d); setCategory(""); }}
            className={cx("flex-1 rounded-lg py-2 text-[14px] font-medium", direction === d ? "bg-surface shadow-soft" : "text-muted")}>
            {d === "borrowed" ? "I owe" : "Owed to me"}
          </button>
        ))}
      </div>
      <div>
        <input value={who} onChange={e => setWho(e.target.value)} aria-label="Who" className="field h-11"
          placeholder={mine ? "Who? e.g. Tailor (Mr Kunle)" : "Who? e.g. Bola"} />
        {mine && !who && (
          <div className="mt-1.5 flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            {OWE_HINTS.map(h => (
              <button type="button" key={h} onClick={() => setWho(h)} className="shrink-0 rounded-full border border-border px-2.5 py-1 text-[12px] text-muted">{h}</button>
            ))}
          </div>
        )}
      </div>
      <input value={what} onChange={e => setWhat(e.target.value)} aria-label="What for" className="field h-11"
        placeholder={mine ? "For what? e.g. Agbada for the wedding" : "For what?"} />
      <Amount raw={raw} setRaw={setRaw} currency={currency} onCurrency={setCurrency} label="Amount agreed" />

      <div>
        <p className="mb-1.5 text-[12px] font-medium text-muted">Category, for when it's paid</p>
        <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {cats.map(c => (
            <button type="button" key={c} onClick={() => setCategory(category === c ? "" : c)} aria-pressed={category === c}
              className={cx("flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1.5 text-[12px]",
                category === c ? "border-accent bg-accent-soft font-medium text-accent-strong" : "border-border text-muted")}>
              <span aria-hidden>{catEmoji(c, mine ? "expense" : "income")}</span>{c}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="text-[12px] font-medium text-muted">
          Date agreed
          <input type="date" required value={agreed} max={today} onChange={e => setAgreed(e.target.value)} className="field mt-1 h-11" />
        </label>
        <label className="text-[12px] font-medium text-muted">
          Pay by (optional)
          <input type="date" value={due} min={agreed} onChange={e => setDue(e.target.value)} className="field mt-1 h-11" />
        </label>
      </div>

      {!item && (
        <label className="block text-[12px] font-medium text-muted">
          {mine ? "Paid part of it already? (optional)" : "Received part already? (optional)"}
          <input inputMode="decimal" value={deposit} onChange={e => setDeposit(e.target.value)} aria-label="Part paid" className="field mt-1 h-11" placeholder="e.g. 10k deposit" />
        </label>
      )}

      {amount > 0 && (
        <Note tone="accent">
          <span>
            {mine ? "You owe " : "You're owed "}<b>{fmtMoney(Math.max(0, amount - paidNow), currency)}</b>
            {paidNow > 0 ? ` (after ${fmtMoney(paidNow, currency)} paid)` : ""}{due ? `, by ${plainDay(due)}` : ""}.
          </span>
        </Note>
      )}

      <details className="text-[12px] text-muted">
        <summary className="cursor-pointer">Currency: {currency}</summary>
        <select value={currency} onChange={e => setCurrency(e.target.value)} aria-label="Currency" className="field mt-1 h-10">
          {CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.symbol} {c.code}</option>)}
        </select>
      </details>

      {mine && due && (
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={remind} onChange={e => setRemind(e.target.checked)} className="size-4 accent-[var(--accent)]" />
          <Bell size={13} className="text-muted" /> Remind me the day before
        </label>
      )}

      <div className="flex items-center gap-2 pt-1">
        {item && (
          <>
            <Button
              type="button" variant="ghost" className="text-danger" aria-label="Delete this"
              onClick={async () => {
                if (await confirm({ title: `Delete what you owe ${item.counterparty}?`, body: "Its payment history goes too; recorded entries stay.", ok: "Delete", danger: true })) {
                  deleteLoan(item.id);
                  toast("Deleted");
                  onClose();
                }
              }}
            >
              <Trash2 size={14} />
            </Button>
            <Button type="button" variant="ghost" onClick={() => { put("loans", item.id, { closed: !item.closed }); onClose(); }}>
              {item.closed ? "Reopen" : "Write it off"}
            </Button>
          </>
        )}
        <span className="flex-1" />
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary">{item ? "Save" : "Add"}</Button>
      </div>
    </form>
  );
}
