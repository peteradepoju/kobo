import { useMemo, useState } from "react";
import { AlertTriangle, Archive, Bell, Check, Pencil, Plus, Repeat, Trash2, Undo2 } from "lucide-react";
import { Page } from "../components/shell";
import { Button, Empty, Modal, Note, Tile, cx, toast, useConfirm } from "../components/ui";
import { Amount } from "../components/amount";
import { addBill, categoryList, deleteBill, payBill, unpayBill } from "../lib/actions";
import { STEPS, duesBetween, missed, monthlyCost, nextDue, stepLabel } from "../lib/bill-math";
import { addDays, niceDay, plainDay, today as todayFn } from "../lib/dates";
import { billsCsv } from "../lib/io";
import { METHODS, METHOD_SHORT, catEmoji, convert, money as fmtMoney, parseAmount } from "../lib/money";
import type { Bill } from "../lib/model";
import { put, useColl, useSettings } from "../lib/store";

/**
 * The things that come round again: rent, DStv, data, school fees. Kobo works out each due
 * date and you tick it off, which records the expense — so a bill is both a reminder and a
 * receipt without being typed twice.
 */
export function BillsPage() {
  const s = useSettings();
  const bills = useColl("bills");
  const [form, setForm] = useState<Bill | "new" | null>(null);
  const [archived, setArchived] = useState(false);
  const today = todayFn();
  const money = (v: number, c = s.base) => fmtMoney(v, c);

  const rows = useMemo(() => bills
    .filter(b => b.archived === archived)
    .map(b => ({ bill: b, next: nextDue(b, today), late: missed(b, today) }))
    .sort((a, b) => (a.next?.due ?? "9999").localeCompare(b.next?.due ?? "9999")),
    [bills, archived, today]);

  const live = bills.filter(b => !b.archived);
  const perMonth = live.reduce((a, b) => a + (convert(monthlyCost(b), b.currency, s.base, s.rates) ?? 0), 0);
  const dueSoon = rows.filter(r => r.next && !r.next.overdue && r.next.due <= addDays(today, 7));
  const late = rows.filter(r => r.late.length);

  return (
    <Page>
      <div className="mb-4 grid grid-cols-3 gap-2.5 sm:gap-3">
        <Tile label="Bills a month" value={money(perMonth)} hint={`${live.length} bill${live.length === 1 ? "" : "s"}`} />
        <Tile label="Due this week" value={String(dueSoon.length)} hint={dueSoon[0] ? dueSoon[0].bill.name : "nothing"} />
        <Tile label="Past due" value={String(late.length)} tone={late.length ? "danger" : undefined} hint={late.length ? "tick them off or pay now" : "all up to date"} />
      </div>

      <div className="mb-4 flex items-center gap-2">
        <Button variant="primary" onClick={() => setForm("new")}><Plus size={15} /> Add a bill</Button>
        {bills.some(b => b.archived) && <Button variant="ghost" onClick={() => setArchived(a => !a)}>{archived ? "Active bills" : "Archived"}</Button>}
        <span className="flex-1" />
        {bills.length > 0 && <Button variant="ghost" onClick={billsCsv}>CSV</Button>}
      </div>

      {!rows.length ? (
        <Empty title={archived ? "Nothing archived" : "No bills yet"} icon={<Repeat size={28} />}>
          Add what comes round every month: rent, DStv, data, the generator service, school fees. Kobo keeps the dates and you tick each one off as you pay — the expense is recorded for you.
        </Empty>
      ) : (
        <div className="space-y-3">
          {rows.map(({ bill, next, late }) => (
            <BillCard key={bill.id} bill={bill} next={next} late={late} onEdit={() => setForm(bill)} />
          ))}
        </div>
      )}

      <BillModal editing={form} onClose={() => setForm(null)} />
    </Page>
  );
}

function BillCard({ bill, next, late, onEdit }: { bill: Bill; next: ReturnType<typeof nextDue>; late: string[]; onEdit: () => void }) {
  const [paying, setPaying] = useState<string | null>(null);
  const today = todayFn();
  // The other dates still waiting: the ones already missed come before the ones coming up,
  // so a bill you've let slip asks to be caught up rather than paid a year ahead.
  const waiting = [...missed(bill, today), ...duesBetween(bill, today, addDays(today, 70))]
    .filter((d, i, all) => all.indexOf(d) === i && !bill.paid.some(p => p.due === d) && d !== next?.due)
    .slice(0, 2);
  const history = [...bill.paid].sort((a, b) => b.due.localeCompare(a.due)).slice(0, 3);

  return (
    <section className={cx("card p-4", late.length > 0 && "border-danger/40 bg-danger/5")}>
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-[17px]" aria-hidden>{catEmoji(bill.category, "expense")}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold">{bill.name}</p>
          <p className="truncate text-[11.5px] text-muted">
            {fmtMoney(Number(bill.amount), bill.currency)} · {stepLabel(bill.every).toLowerCase()}
            {bill.remind && <> · <Bell size={10} className="inline" /> {bill.remindDays === 0 ? "on the day" : `${bill.remindDays} day${bill.remindDays === 1 ? "" : "s"} before`}</>}
          </p>
          {next ? (
            <p className={cx("mt-0.5 text-[12.5px]", next.overdue ? "font-medium text-danger" : "text-faint")}>
              {next.overdue ? <><AlertTriangle size={11} className="inline" /> was due {niceDay(next.due)}</> : <>due {niceDay(next.due)}</>}
              {late.length > 1 && <> · {late.length} unpaid in all</>}
            </p>
          ) : <p className="mt-0.5 text-[12.5px] text-faint">Finished</p>}
        </div>
        <Button size="sm" variant="ghost" onClick={onEdit} aria-label={`Edit ${bill.name}`}><Pencil size={13} /></Button>
      </div>

      {next && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button size="sm" variant="primary" onClick={() => setPaying(next.due)}>
            <Check size={14} /> Paid {fmtMoney(Number(bill.amount), bill.currency, { compact: true })}
          </Button>
          {waiting.map(d => (
            <Button key={d} size="sm" variant="ghost" onClick={() => setPaying(d)} title={`Pay the one due ${plainDay(d)}`}>
              {d < today ? <AlertTriangle size={12} className="text-danger" /> : null}{plainDay(d)}
            </Button>
          ))}
        </div>
      )}

      {history.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5 border-t border-border pt-2.5">
          {history.map(p => (
            <li key={p.due}>
              <button
                onClick={() => { unpayBill(bill, p.due); toast(`${bill.name} for ${plainDay(p.due)} marked unpaid`, { sub: p.txId ? "Its entry was removed too." : undefined }); }}
                className="flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 text-[11.5px] text-muted hover:text-fg"
                title="Mark unpaid again"
              >
                <Check size={11} className="text-success" /> {plainDay(p.due)} <Undo2 size={10} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <PayModal bill={bill} due={paying} onClose={() => setPaying(null)} />
    </section>
  );
}

function PayModal({ bill, due, onClose }: { bill: Bill; due: string | null; onClose: () => void }) {
  return (
    <Modal open={!!due} onClose={onClose} title={`Pay ${bill.name}`}>
      {due && <PayForm key={due} bill={bill} due={due} onClose={onClose} />}
    </Modal>
  );
}

function PayForm({ bill, due, onClose }: { bill: Bill; due: string; onClose: () => void }) {
  const [raw, setRaw] = useState(String(Number(bill.amount)));
  const [day, setDay] = useState(due > todayFn() ? todayFn() : due);
  const [toBudget, setToBudget] = useState(true);
  const value = parseAmount(raw);
  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        if (!value) { toast("Enter what you paid", { tone: "error" }); return; }
        payBill(bill, due, { amount: value, day, toBudget });
        toast(`${bill.name} paid`, { sub: toBudget ? `${fmtMoney(value, bill.currency)} recorded as money out` : "Not added to your entries" });
        onClose();
      }}
      className="space-y-3"
    >
      <p className="text-[13px] text-muted">For the payment due {plainDay(due)}.</p>
      <Amount raw={raw} setRaw={setRaw} currency={bill.currency} autoFocus tone="expense" label="Paid" />
      <label className="block text-[12px] font-medium text-muted">
        Date paid
        <input type="date" value={day} max={todayFn()} onChange={e => setDay(e.target.value)} className="field mt-1 h-11" />
      </label>
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" checked={toBudget} onChange={e => setToBudget(e.target.checked)} className="size-4 accent-[var(--accent)]" />
        Record it as money out under {bill.category}
      </label>
      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary">Save</Button>
      </div>
    </form>
  );
}

function BillModal({ editing, onClose }: { editing: Bill | "new" | null; onClose: () => void }) {
  return (
    <Modal open={!!editing} onClose={onClose} title={editing === "new" ? "Add a bill" : "Edit bill"}>
      {editing && <BillForm key={editing === "new" ? "new" : editing.id} bill={editing === "new" ? null : editing} onClose={onClose} />}
    </Modal>
  );
}

function BillForm({ bill, onClose }: { bill: Bill | null; onClose: () => void }) {
  const s = useSettings();
  const confirm = useConfirm();
  const today = todayFn();
  const [name, setName] = useState(bill?.name ?? "");
  const [raw, setRaw] = useState(bill ? String(Number(bill.amount)) : "");
  const [currency, setCurrency] = useState(bill?.currency ?? s.base);
  const [category, setCategory] = useState(bill?.category ?? "Rent & housing");
  const [method, setMethod] = useState(bill?.method ?? "transfer");
  const [every, setEvery] = useState<Bill["every"]>(bill?.every ?? "month");
  const [start, setStart] = useState(bill?.start ?? today);
  const [until, setUntil] = useState(bill?.until ?? "");
  const [remind, setRemind] = useState(bill?.remind ?? true);
  const [remindDays, setRemindDays] = useState(String(bill?.remindDays ?? 2));
  const [note, setNote] = useState(bill?.note ?? "");
  const amount = parseAmount(raw) ?? 0;
  const preview = duesBetween({ every, start, until: until || null }, start, addDays(start, every === "year" ? 1200 : 400)).slice(0, 3);

  const save = () => {
    if (!name.trim()) { toast("What is the bill for?", { tone: "error" }); return; }
    if (!amount) { toast("How much is it?", { tone: "error" }); return; }
    const row = {
      name: name.trim(), amount, currency, category, method, every, start,
      until: until || null, remind, remindDays: Math.max(0, Number(remindDays) || 0), note: note.trim() || null,
    };
    if (bill) put("bills", bill.id, row);
    else addBill(row as never);
    toast(bill ? "Bill saved" : `${name.trim()} added`);
    onClose();
  };

  return (
    <form onSubmit={e => { e.preventDefault(); save(); }} className="space-y-3">
      <input autoFocus value={name} onChange={e => setName(e.target.value)} aria-label="What is it" className="field h-11"
        placeholder="What is it? e.g. Rent, DStv, MTN data, school fees" />
      <Amount raw={raw} setRaw={setRaw} currency={currency} onCurrency={setCurrency} label="How much, each time" />
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[12px] font-medium text-muted">
          How often
          <select value={every} onChange={e => setEvery(e.target.value as Bill["every"])} className="field mt-1 h-11">
            {STEPS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </label>
        <label className="text-[12px] font-medium text-muted">
          {every === "once" ? "Due" : "First one due"}
          <input type="date" value={start} onChange={e => setStart(e.target.value)} className="field mt-1 h-11" />
        </label>
      </div>
      <label className="block text-[12px] font-medium text-muted">
        Category
        <select value={category} onChange={e => setCategory(e.target.value)} className="field mt-1 h-11">
          {categoryList("expense").map(c => <option key={c} value={c}>{catEmoji(c, "expense")} {c}</option>)}
        </select>
      </label>
      <div>
        <p className="mb-1.5 text-[12px] font-medium text-muted">Paid by</p>
        <div className="flex flex-wrap gap-1.5">
          {METHODS.map(([k]) => (
            <button type="button" key={k} onClick={() => setMethod(k)} aria-pressed={method === k}
              className={cx("rounded-full border px-3 py-1.5 text-[12.5px]", method === k ? "border-accent bg-accent-soft font-medium text-accent-strong" : "border-border")}>
              {METHOD_SHORT[k]}
            </button>
          ))}
        </div>
      </div>
      {every !== "once" && (
        <label className="block text-[12px] font-medium text-muted">
          Stop after (optional)
          <input type="date" value={until} min={start} onChange={e => setUntil(e.target.value)} className="field mt-1 h-11" />
        </label>
      )}
      <label className="flex items-center gap-2 text-[13px]">
        <input type="checkbox" checked={remind} onChange={e => setRemind(e.target.checked)} className="size-4 accent-[var(--accent)]" />
        <Bell size={13} className="text-muted" /> Remind me
        {remind && (
          <select value={remindDays} onChange={e => setRemindDays(e.target.value)} aria-label="How long before" className="field h-8 w-auto py-0 text-[12.5px]">
            <option value="0">on the day</option>
            <option value="1">1 day before</option>
            <option value="2">2 days before</option>
            <option value="3">3 days before</option>
            <option value="7">a week before</option>
          </select>
        )}
      </label>
      <input value={note} onChange={e => setNote(e.target.value)} placeholder="Note (optional): the account, the meter number…" aria-label="Note" className="field h-11" />
      {amount > 0 && preview.length > 0 && (
        <Note tone="accent">
          <span>
            {fmtMoney(amount, currency)} {every === "once" ? "on" : "from"} {plainDay(preview[0])}
            {every !== "once" && preview.length > 1 && <>, then {preview.slice(1).map(plainDay).join(", ")}…</>}
            {every !== "once" && <> · about {fmtMoney(monthlyCost({ every, amount }), currency)} a month</>}
          </span>
        </Note>
      )}
      <div className="flex items-center gap-2 pt-1">
        {bill && (
          <>
            <Button type="button" variant="ghost" onClick={() => { put("bills", bill.id, { archived: !bill.archived }); onClose(); }}>
              <Archive size={13} /> {bill.archived ? "Restore" : "Archive"}
            </Button>
            <Button
              type="button" variant="ghost" className="text-danger" aria-label="Delete this bill"
              onClick={async () => {
                if (await confirm({ title: `Delete ${bill.name}?`, body: "The entries it already recorded stay in your history.", ok: "Delete", danger: true })) {
                  deleteBill(bill.id);
                  toast("Bill deleted");
                  onClose();
                }
              }}
            >
              <Trash2 size={13} />
            </Button>
          </>
        )}
        <span className="flex-1" />
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary">{bill ? "Save" : "Add bill"}</Button>
      </div>
    </form>
  );
}
