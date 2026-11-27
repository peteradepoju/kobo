import { useMemo, useState } from "react";
import { Archive, ArrowDownLeft, ArrowUpRight, ChevronLeft, Download, Pencil, Percent, PiggyBank, Plus, Target, Trash2 } from "lucide-react";
import { Page } from "../components/shell";
import { Line } from "../components/charts";
import { Button, Empty, Modal, Note, Panel, cx, toast, useConfirm } from "../components/ui";
import { Amount } from "../components/amount";
import { addEntry, addPlace, deletePlace } from "../lib/actions";
import { placeBalance, savingsTotal } from "../lib/compute";
import { localInput, niceDay, niceTime, plainDay } from "../lib/dates";
import { savingsCsv } from "../lib/io";
import { CURRENCIES, SAVINGS_KINDS, convert, money as fmtMoney, parseAmount, savingsKind } from "../lib/money";
import type { Entry, Place } from "../lib/model";
import { put, remove, useColl, useSettings } from "../lib/store";

/** Money put aside: where it is, and every deposit, withdrawal and interest payment. */
export function SavingsPage() {
  const s = useSettings();
  const places = useColl("places");
  const entries = useColl("entries");
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<Place | "new" | null>(null);
  const [archived, setArchived] = useState(false);
  const total = useMemo(() => savingsTotal(places, entries, s.base, s.rates), [places, entries, s.base, s.rates]);

  const growth = useMemo(() => {
    const cur = new Map(places.map(p => [p.id, p.currency]));
    const sorted = [...entries].sort((a, b) => `${a.day}${a.time ?? ""}`.localeCompare(`${b.day}${b.time ?? ""}`));
    let run = 0;
    const pts: { x: string; y: number; label: string }[] = [];
    for (const e of sorted) {
      const v = convert(Number(e.amount), cur.get(e.placeId) ?? s.base, s.base, s.rates) ?? 0;
      run += e.kind === "withdrawal" ? -v : v;
      if (pts.length && pts[pts.length - 1].x === e.day) pts[pts.length - 1].y = Math.round(run);
      else pts.push({ x: e.day, y: Math.round(run), label: plainDay(e.day) });
    }
    return pts;
  }, [entries, places, s.base, s.rates]);

  const open = places.find(p => p.id === openId);
  if (open) return <Detail place={open} onBack={() => setOpenId(null)} onEdit={() => setForm(open)} form={<PlaceModal editing={form} onClose={() => setForm(null)} />} />;

  const shown = places.filter(p => p.archived === archived);
  return (
    <Page>
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <div className="flex-1">
          <p className="text-[12px] text-muted">Total saved</p>
          <p className="text-[30px] font-semibold tabular">{fmtMoney(total.total, s.base)}</p>
        </div>
        {places.some(p => p.archived) && (
          <Button variant="ghost" onClick={() => setArchived(a => !a)}>{archived ? "Active places" : "Archived"}</Button>
        )}
        <Button variant="primary" onClick={() => setForm("new")}><Plus size={15} /> Add a place</Button>
      </div>
      {total.missing > 0 && <div className="mb-4"><Note>{total.missing} place{total.missing === 1 ? "" : "s"} in a currency with no exchange rate aren't counted in the total.</Note></div>}

      {growth.length > 1 && (
        <Panel title="Savings over time" className="mb-5">
          <Line points={growth} fmt={v => fmtMoney(v, s.base)} label="Total savings over time" />
        </Panel>
      )}

      {!shown.length ? (
        <Empty title={archived ? "Nothing archived" : "No savings places yet"} icon={<PiggyBank size={28} />}>
          Add where your savings actually are: a bank account, PiggyVest, a fixed deposit, treasury bills, ajo, dollars, cash at home. Then log each deposit as it goes in.
        </Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {shown.map(p => {
            const bal = placeBalance(entries, p.id);
            const inBase = p.currency !== s.base ? convert(bal, p.currency, s.base, s.rates) : null;
            const last = [...entries].filter(e => e.placeId === p.id).sort((a, b) => b.day.localeCompare(a.day))[0];
            const k = savingsKind(p.kind);
            return (
              <button key={p.id} onClick={() => setOpenId(p.id)} className="card p-4 text-left transition-shadow hover:shadow-soft">
                <div className="flex items-center gap-2">
                  <span className="text-lg" aria-hidden>{k[2]}</span>
                  <p className="min-w-0 flex-1 truncate font-semibold">{p.name}</p>
                  <span className="text-[11px] text-faint">{p.currency}</span>
                </div>
                {p.description && <p className="mt-0.5 line-clamp-1 text-[12px] text-muted">{p.description}</p>}
                <p className="mt-2 text-[19px] font-semibold tabular">{fmtMoney(bal, p.currency)}</p>
                {inBase !== null && <p className="text-[11px] text-faint">≈ {fmtMoney(inBase, s.base)}</p>}
                {p.goal ? <Goal balance={bal} goal={Number(p.goal)} currency={p.currency} date={p.goalDate} /> : null}
                <p className="mt-2 text-[11px] text-faint">
                  {last ? `Last: ${last.kind} ${fmtMoney(Number(last.amount), p.currency)} · ${niceDay(last.day)}` : "Nothing logged yet"}
                </p>
              </button>
            );
          })}
        </div>
      )}
      <PlaceModal editing={form} onClose={() => setForm(null)} />
    </Page>
  );
}

function Goal({ balance, goal, currency, date }: { balance: number; goal: number; currency: string; date: string | null }) {
  const pct = Math.max(0, Math.min(100, (balance / goal) * 100));
  return (
    <div className="mt-2">
      <div className="h-1.5 rounded-full bg-surface-2"><div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} /></div>
      <p className="mt-1 flex items-center gap-1 text-[11px] text-muted">
        <Target size={11} /> {Math.round(pct)}% of {fmtMoney(goal, currency, { compact: true })}{date ? ` by ${plainDay(date)}` : ""}
      </p>
    </div>
  );
}

function Detail({ place, onBack, onEdit, form }: { place: Place; onBack: () => void; onEdit: () => void; form: React.ReactNode }) {
  const all = useColl("entries");
  const confirm = useConfirm();
  const [adding, setAdding] = useState<Entry["kind"] | null>(null);
  const mine = useMemo(() => all.filter(e => e.placeId === place.id).sort((a, b) => `${b.day}${b.time ?? ""}`.localeCompare(`${a.day}${a.time ?? ""}`)), [all, place.id]);
  const balance = placeBalance(all, place.id);
  const running = useMemo(() => {
    const asc = [...mine].reverse();
    let run = 0;
    const m = new Map<string, number>();
    for (const e of asc) { run += e.kind === "withdrawal" ? -Number(e.amount) : Number(e.amount); m.set(e.id, run); }
    return m;
  }, [mine]);
  const k = savingsKind(place.kind);

  return (
    <Page>
      <button onClick={onBack} className="mb-4 flex items-center gap-1 text-[13px] text-muted hover:text-fg"><ChevronLeft size={15} /> All savings</button>
      <div className="card mb-4 p-5">
        <div className="flex items-start gap-3">
          <span className="text-2xl" aria-hidden>{k[2]}</span>
          <div className="min-w-0 flex-1">
            <h1 className="text-[19px] font-semibold">{place.name}</h1>
            <p className="text-[12px] text-muted">{k[1]} · {place.currency}</p>
            {place.description && <p className="mt-2 whitespace-pre-wrap text-[13px]">{place.description}</p>}
          </div>
          <Button size="sm" variant="ghost" onClick={onEdit}><Pencil size={13} /> Edit</Button>
        </div>
        <p className="mt-4 text-[30px] font-semibold tabular">{fmtMoney(balance, place.currency)}</p>
        {place.goal ? <Goal balance={balance} goal={Number(place.goal)} currency={place.currency} date={place.goalDate} /> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => setAdding("deposit")}><ArrowDownLeft size={14} /> Deposit</Button>
          <Button onClick={() => setAdding("withdrawal")}><ArrowUpRight size={14} /> Withdraw</Button>
          <Button variant="ghost" onClick={() => setAdding("interest")}><Percent size={14} /> Interest</Button>
          <span className="flex-1" />
          <Button variant="ghost" onClick={() => savingsCsv(place.id)}><Download size={14} /> CSV</Button>
        </div>
      </div>

      <Panel title="Everything logged here">
        {!mine.length ? <p className="text-[13px] text-muted">Nothing yet. Log your first deposit.</p> : (
          <ul className="divide-y divide-border">
            {mine.map(e => (
              <li key={e.id} className="group flex items-center gap-3 py-2.5">
                <span className={cx("grid size-8 shrink-0 place-items-center rounded-full",
                  e.kind === "withdrawal" ? "bg-danger/10 text-danger" : "bg-success/10 text-success")}>
                  {e.kind === "withdrawal" ? <ArrowUpRight size={14} /> : e.kind === "interest" ? <Percent size={13} /> : <ArrowDownLeft size={14} />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] capitalize">{e.kind}{e.note && <span className="normal-case text-muted"> · {e.note}</span>}</p>
                  <p className="text-[11px] text-faint">
                    {niceDay(e.day)}{e.time ? ` ${niceTime(e.time)}` : ""} · balance {fmtMoney(running.get(e.id) ?? 0, place.currency)}
                  </p>
                </div>
                <span className={cx("font-medium tabular", e.kind === "withdrawal" ? "text-danger" : "text-success")}>
                  {e.kind === "withdrawal" ? "−" : "+"}{fmtMoney(Number(e.amount), place.currency)}
                </span>
                <button
                  aria-label="Delete this entry"
                  onClick={async () => { if (await confirm({ title: "Delete this entry?", ok: "Delete", danger: true })) remove("entries", e.id); }}
                  className="text-faint opacity-60 hover:text-danger sm:opacity-0 sm:group-hover:opacity-100"
                >
                  <Trash2 size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <EntryModal place={place} kind={adding} onClose={() => setAdding(null)} />
      {form}
    </Page>
  );
}

function EntryModal({ place, kind, onClose }: { place: Place; kind: Entry["kind"] | null; onClose: () => void }) {
  return (
    <Modal open={!!kind} onClose={onClose} title={kind ? `${kind[0].toUpperCase()}${kind.slice(1)} · ${place.name}` : ""}>
      {kind && <EntryForm key={kind} place={place} kind={kind} onClose={onClose} />}
    </Modal>
  );
}

function EntryForm({ place, kind, onClose }: { place: Place; kind: Entry["kind"]; onClose: () => void }) {
  const all = useColl("entries");
  const confirm = useConfirm();
  const [raw, setRaw] = useState("");
  const [when, setWhen] = useState(() => localInput());
  const [note, setNote] = useState("");
  const value = parseAmount(raw);

  const save = async () => {
    if (!value) { toast("Enter an amount", { tone: "error" }); return; }
    if (kind === "withdrawal" && value > placeBalance(all, place.id)) {
      const ok = await confirm({ title: "That's more than the balance", body: "Record it anyway?", ok: "Record it" });
      if (!ok) return;
    }
    const [day, time] = when.split("T");
    addEntry({ placeId: place.id, kind, amount: value, note, day, time: time || null });
    toast(`${kind[0].toUpperCase()}${kind.slice(1)} of ${fmtMoney(value, place.currency)} logged`);
    onClose();
  };

  return (
    <form onSubmit={e => { e.preventDefault(); void save(); }} className="space-y-3">
      <Amount raw={raw} setRaw={setRaw} currency={place.currency} autoFocus tone={kind === "withdrawal" ? "expense" : "income"} />
      <label className="block text-[12px] font-medium text-muted">
        When
        <input type="datetime-local" value={when} onChange={e => setWhen(e.target.value)} className="field mt-1 h-11" />
      </label>
      <input value={note} onChange={e => setNote(e.target.value)} placeholder="Note (optional), e.g. from November salary" aria-label="Note" className="field h-11" />
      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary">Save</Button>
      </div>
    </form>
  );
}

function PlaceModal({ editing, onClose }: { editing: Place | "new" | null; onClose: () => void }) {
  return (
    <Modal open={!!editing} onClose={onClose} title={editing === "new" ? "Add a savings place" : "Edit savings place"}>
      {editing && <PlaceForm key={editing === "new" ? "new" : editing.id} place={editing === "new" ? null : editing} onClose={onClose} />}
    </Modal>
  );
}

function PlaceForm({ place, onClose }: { place: Place | null; onClose: () => void }) {
  const s = useSettings();
  const confirm = useConfirm();
  const [name, setName] = useState(place?.name ?? "");
  const [kind, setKind] = useState(place?.kind ?? "app");
  const [currency, setCurrency] = useState(place?.currency ?? s.base);
  const [description, setDescription] = useState(place?.description ?? "");
  const [goal, setGoal] = useState(place?.goal ? String(place.goal) : "");
  const [goalDate, setGoalDate] = useState(place?.goalDate ?? "");

  const save = () => {
    if (!name.trim()) { toast("Give it a name, like “PiggyVest Safelock”", { tone: "error" }); return; }
    const row = { name: name.trim(), kind, currency, description: description.trim() || null, goal: goal ? parseAmount(goal) : null, goalDate: goalDate || null };
    if (place) put("places", place.id, row);
    else addPlace(row as never);
    onClose();
  };

  return (
    <form onSubmit={e => { e.preventDefault(); save(); }} className="space-y-3">
      <input autoFocus value={name} onChange={e => setName(e.target.value)} aria-label="Name" className="field h-11"
        placeholder="Name, e.g. PiggyVest Safelock, GTBank savings" />
      <div className="grid grid-cols-3 gap-2">
        <select value={kind} onChange={e => setKind(e.target.value)} aria-label="What kind" className="field col-span-2 h-11">
          {SAVINGS_KINDS.map(([k, label, emoji]) => <option key={k} value={k}>{emoji} {label}</option>)}
        </select>
        <select value={currency} onChange={e => setCurrency(e.target.value)} aria-label="Currency" className="field h-11">
          {CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
        </select>
      </div>
      <textarea value={description} onChange={e => setDescription(e.target.value)} rows={3} aria-label="Where it is and how it works" className="field text-[13px]"
        placeholder="Where it is and how it works, e.g. “Locked till March 2027 at 18% a year”, or “Ajo with the office, ₦20k a month, my turn in June”" />
      <div className="grid grid-cols-2 gap-2">
        <input value={goal} onChange={e => setGoal(e.target.value)} inputMode="decimal" aria-label="Goal" className="field h-11" placeholder="Goal (optional), e.g. 1m" />
        <input type="date" value={goalDate} onChange={e => setGoalDate(e.target.value)} aria-label="Goal date" className="field h-11" />
      </div>
      <div className="flex items-center gap-2 pt-1">
        {place && (
          <>
            <Button type="button" variant="ghost" onClick={() => { put("places", place.id, { archived: !place.archived }); onClose(); }}>
              <Archive size={13} /> {place.archived ? "Restore" : "Archive"}
            </Button>
            <Button
              type="button" variant="ghost" className="text-danger" aria-label="Delete this place"
              onClick={async () => {
                if (await confirm({ title: `Delete ${place.name}?`, body: "Its deposits and withdrawals go too. Your budget entries aren't touched.", ok: "Delete", danger: true })) {
                  deletePlace(place.id);
                  toast("Savings place deleted");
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
        <Button type="submit" variant="primary">Save</Button>
      </div>
    </form>
  );
}
