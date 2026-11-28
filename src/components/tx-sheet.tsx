import { useMemo, useRef, useState } from "react";
import { CalendarDays, Camera, ChevronDown, Loader2, Plus, Sparkles, Trash2, X } from "lucide-react";
import { Amount, QUICK_ADDS } from "./amount";
import { Button, Modal, cx, toast, useConfirm, useIsMobile } from "./ui";
import { addCategory, addTransaction, categoriesByUse, deleteTransaction, editTransaction, recentLike } from "../lib/actions";
import { aiReady, readReceipt } from "../lib/ai";
import { aiMessage } from "../lib/gemini";
import { deleteFile, saveFile } from "../lib/files";
import { today as todayFn, addDays, nowTime, niceTime } from "../lib/dates";
import { METHODS, METHOD_SHORT, catEmoji, money, parseAmount } from "../lib/money";
import type { Transaction } from "../lib/model";
import { closeTx, useUI } from "../lib/ui-state";
import { useRec, useSettings, useVersion } from "../lib/store";
import { Receipts } from "./receipts";
import { Keypad } from "./keypad";
import { buzz } from "../lib/haptics";

/** What the folded-away details add up to, so nothing is hidden without a trace. */
function summary({ kind, method, day, time, note, files }: {
  kind: Transaction["kind"]; method: string; day: string; time: string | null; note: string; files: string[];
}) {
  const bits = [
    kind === "expense" ? METHOD_SHORT[method] : null,
    day === todayFn() ? "Today" : day === addDays(todayFn(), -1) ? "Yesterday" : day,
    time ? niceTime(time) : null,
    note.trim() || null,
    files.length ? `${files.length} receipt${files.length === 1 ? "" : "s"}` : null,
  ].filter(Boolean);
  return bits.join(" · ");
}

/** Add or change an entry. Built for thumbs: big amount, everything else a tap. */
export function TxSheet() {
  const ui = useUI();
  const open = !!ui.tx;
  const editing = useRec("transactions", ui.tx?.editing ?? null);
  return (
    <Modal open={open} onClose={closeTx} bare>
      {open && <Form key={ui.tx?.editing ?? "new"} editing={editing ?? null} draft={ui.tx!.draft} />}
    </Modal>
  );
}

function Form({ editing, draft }: { editing: Transaction | null; draft: Partial<Transaction> }) {
  const s = useSettings();
  useVersion(); // category lists come from the store, so redraw when it changes
  const confirm = useConfirm();
  const [kind, setKind] = useState<Transaction["kind"]>(editing?.kind ?? draft.kind ?? "expense");
  const [raw, setRaw] = useState(editing ? String(Number(editing.amount)) : draft.amount ? String(draft.amount) : "");
  const [currency, setCurrency] = useState(editing?.currency ?? draft.currency ?? s.base);
  const [category, setCategory] = useState(editing?.category ?? draft.category ?? "");
  const [method, setMethod] = useState(editing?.method ?? draft.method ?? "transfer");
  const [day, setDay] = useState(editing?.day ?? draft.day ?? todayFn());
  const [time, setTime] = useState<string | null>(editing?.time ?? draft.time ?? null);
  const [note, setNote] = useState(editing?.note ?? draft.note ?? "");
  const [files, setFiles] = useState<string[]>(editing?.files ?? draft.files ?? []);
  const mobile = useIsMobile();
  const [details, setDetails] = useState(false);
  const [allCats, setAllCats] = useState(false);
  const [newCat, setNewCat] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const photo = useRef<HTMLInputElement>(null);
  const value = parseAmount(raw);
  const [{ today, yesterday }] = useState(() => ({ today: todayFn(), yesterday: addDays(todayFn(), -1) }));

  const ordered = useMemo(() => categoriesByUse(kind), [kind]);
  const shown = allCats ? ordered : ordered.slice(0, 8);
  if (category && !shown.includes(category)) shown.push(category); // even one you've since hidden
  const recent = useMemo(() => (editing ? [] : recentLike(kind)), [editing, kind]);

  /** A photo of a receipt, read by your own Gemini key, fills in what it can see. */
  const onPhoto = async (file: File) => {
    try {
      const { rec, blob } = await saveFile(file);
      setFiles(f => [...f, rec.id]);
      if (!aiReady()) { toast("Receipt attached", { sub: "Add a Gemini key under Settings → AI to have it read automatically." }); return; }
      setReading(true);
      // The shrunk copy, not the camera's original: it reads just as well and costs a
      // fraction of the data and of your free Gemini allowance.
      const got = await readReceipt(blob);
      if (got.amount && !value) setRaw(String(got.amount));
      if (got.category && !category) setCategory(got.category);
      if (got.method) setMethod(got.method);
      if (got.day) setDay(got.day);
      if (got.note && !note) setNote(got.note);
      toast("Read from the receipt", { sub: "Check it before saving." });
    } catch (e) {
      toast(e instanceof Error && e.message.includes("8MB") ? e.message : aiMessage(e), { tone: "error" });
    } finally {
      setReading(false);
    }
  };

  const save = (again = false) => {
    if (!value) { buzz("warn"); toast("Enter an amount, like 2500 or 5k", { tone: "error" }); return; }
    const row = {
      kind, amount: value, currency,
      category: category || (kind === "expense" ? "Other" : "Other income"),
      method: kind === "expense" ? method : null,
      note: note.trim() || null, day, time, files,
    };
    if (editing) {
      editTransaction(editing.id, row);
      toast(`${money(value, currency)} saved`);
      closeTx();
      return;
    }
    addTransaction(row);
    buzz("bump");
    toast(`${kind === "expense" ? "Money out" : "Money in"}: ${money(value, currency)}`, { sub: category || undefined });
    if (again) { setRaw(""); setNote(""); setFiles([]); } else closeTx();
  };

  const tone = kind === "expense" ? "expense" : "income";
  return (
    <form onSubmit={e => { e.preventDefault(); save(); }} className="flex flex-col">
      <div className={cx("px-4 pt-3 sm:px-5", mobile ? "space-y-2.5 pb-3" : "space-y-4 pb-4")}>
        <div className="flex items-center gap-2">
          <div className="flex flex-1 rounded-xl bg-surface-2 p-1">
            {(["expense", "income"] as const).map(k => (
              <button
                type="button" key={k}
                onClick={() => { setKind(k); setCategory(""); }}
                className={cx("flex-1 rounded-lg py-2 text-[14px] font-medium transition-colors",
                  kind === k ? cx("bg-surface shadow-soft", k === "expense" ? "text-danger" : "text-success") : "text-muted")}
              >
                {k === "expense" ? "Money out" : "Money in"}
              </button>
            ))}
          </div>
          <button type="button" onClick={closeTx} aria-label="Close" className="grid size-9 place-items-center rounded-full text-muted hover:bg-surface-2">
            <X size={18} />
          </button>
        </div>

        <Amount raw={raw} setRaw={setRaw} currency={currency} onCurrency={setCurrency} tone={tone} autoFocus={!mobile} quick={mobile ? undefined : QUICK_ADDS} noKeyboard={mobile} />

        {!mobile && recent.length > 0 && (
          <div>
            <p className="mb-1.5 text-[12px] font-medium text-muted">Again</p>
            <div className="flex gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
              {recent.map(t => (
                <button
                  type="button" key={t.id}
                  onClick={() => { setRaw(String(Number(t.amount))); setCategory(t.category); setNote(t.note ?? ""); if (t.method) setMethod(t.method); setCurrency(t.currency); }}
                  className="flex shrink-0 items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[12.5px] hover:bg-surface-2"
                >
                  <span>{catEmoji(t.category, t.kind)}</span>
                  <span className="max-w-28 truncate">{t.note || t.category}</span>
                  <span className="font-medium tabular">{money(Number(t.amount), t.currency, { compact: true })}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <p className="mb-1.5 text-[12px] font-medium text-muted">Category</p>
          {mobile ? (
            <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 no-scrollbar">
              {shown.map(c => {
                const on = category === c;
                return (
                  <button
                    type="button" key={c} onClick={() => { buzz("tap"); setCategory(on ? "" : c); }} aria-pressed={on}
                    className={cx("flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors",
                      on ? "border-accent bg-accent-soft font-medium text-accent-strong" : "border-border text-muted")}
                  >
                    <span className="text-[16px] leading-none">{catEmoji(c, kind)}</span>{c}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-1.5">
              {shown.map(c => {
                const on = category === c;
                return (
                  <button
                    type="button" key={c} onClick={() => setCategory(on ? "" : c)} aria-pressed={on} title={c}
                    className={cx("flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-xl border px-1 py-1.5 text-center transition-colors",
                      on ? "border-accent bg-accent-soft" : "border-border hover:bg-surface-2")}
                  >
                    <span className="text-[20px] leading-none">{catEmoji(c, kind)}</span>
                    <span className={cx("line-clamp-2 text-[10.5px] leading-tight", on ? "font-medium text-accent-strong" : "text-muted")}>{c}</span>
                  </button>
                );
              })}
            </div>
          )}
          <div className="mt-1.5 flex items-center gap-3 text-[12px]">
            {ordered.length > 8 && (
              <button type="button" onClick={() => setAllCats(v => !v)} className="text-accent">
                {allCats ? "Fewer" : `All categories (${ordered.length})`}
              </button>
            )}
            {newCat === null ? (
              <button type="button" onClick={() => setNewCat("")} className="flex items-center gap-1 text-muted hover:text-fg"><Plus size={12} /> New category</button>
            ) : (
              <input
                autoFocus value={newCat} onChange={e => setNewCat(e.target.value)} placeholder="Category name" aria-label="New category"
                onKeyDown={e => {
                  if (e.key === "Enter") { e.preventDefault(); const n = newCat.trim(); if (n) { addCategory(kind, n); setCategory(n); setAllCats(true); } setNewCat(null); }
                  if (e.key === "Escape") setNewCat(null);
                }}
                onBlur={() => setNewCat(null)}
                className="h-7 flex-1 rounded-md border border-accent px-2 text-[12px] outline-none"
              />
            )}
          </div>
        </div>

        {mobile && (
          <button
            type="button"
            onClick={() => { buzz("tap"); setDetails(d => !d); }}
            className="flex w-full items-center gap-2 rounded-xl bg-surface-2/60 px-3 py-2.5 text-[13px] text-muted"
          >
            <span className="flex-1 text-left">
              {details ? "Fewer details" : summary({ kind, method, day, time, note, files })}
            </span>
            <ChevronDown size={15} className={cx("transition-transform", details && "rotate-180")} />
          </button>
        )}

        {(!mobile || details) && (
          <>
        {kind === "expense" && (
          <div>
            <p className="mb-1.5 text-[12px] font-medium text-muted">Paid by</p>
            <div className="flex flex-wrap gap-1.5">
              {METHODS.map(([k]) => (
                <button
                  type="button" key={k} onClick={() => setMethod(k)} aria-pressed={method === k}
                  className={cx("rounded-full border px-3 py-1.5 text-[12.5px]", method === k ? "border-accent bg-accent-soft font-medium text-accent-strong" : "border-border hover:bg-surface-2")}
                >
                  {METHOD_SHORT[k]}
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <p className="mb-1.5 text-[12px] font-medium text-muted">When</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {([["Today", today], ["Yesterday", yesterday]] as const).map(([label, value]) => (
              <button
                type="button" key={label} onClick={() => setDay(value)} aria-pressed={day === value}
                className={cx("rounded-full border px-3 py-1.5 text-[12.5px]", day === value ? "border-accent bg-accent-soft font-medium text-accent-strong" : "border-border")}
              >
                {label}
              </button>
            ))}
            <label className={cx("flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12.5px]", day !== today && day !== yesterday ? "border-accent bg-accent-soft text-accent-strong" : "border-border")}>
              <CalendarDays size={13} />
              <input type="date" value={day} max={today} onChange={e => e.target.value && setDay(e.target.value)} aria-label="Date" className="w-[7.5rem] bg-transparent outline-none" />
            </label>
            {time !== null ? (
              <span className="flex items-center gap-1 rounded-full border border-accent bg-accent-soft py-0.5 pl-2.5 pr-1 text-[12.5px] text-accent-strong">
                <input type="time" value={time} onChange={e => setTime(e.target.value)} aria-label="Time" className="bg-transparent outline-none" />
                <button type="button" onClick={() => setTime(null)} aria-label="Remove the time" className="grid size-5 place-items-center rounded-full hover:bg-accent/15"><X size={12} /></button>
              </span>
            ) : (
              <button type="button" onClick={() => setTime(nowTime())} className="flex items-center gap-1 rounded-full border border-dashed border-border-strong px-3 py-1.5 text-[12.5px] text-muted hover:text-fg">
                <Plus size={12} /> Time
              </button>
            )}
          </div>
        </div>

        <input
          value={note} onChange={e => setNote(e.target.value)} aria-label="Note"
          placeholder={kind === "expense" ? "What was it for? (optional)" : "Where from? (optional)"}
          className="field h-11"
        />

        <div className="flex items-center gap-2">
          <input ref={photo} type="file" accept="image/*" capture="environment" hidden
            onChange={e => { const f = e.target.files?.[0]; if (f) void onPhoto(f); e.target.value = ""; }} />
          <Button type="button" size="sm" variant="ghost" onClick={() => photo.current?.click()} disabled={reading}>
            {reading ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}
            {reading ? "Reading the receipt…" : "Receipt"}
          </Button>
          {aiReady() && !reading && <span className="flex items-center gap-1 text-[11px] text-faint"><Sparkles size={11} /> read by your Gemini key</span>}
        </div>
        {files.length > 0 && (
          <Receipts
            ids={files}
            onRemove={async id => { setFiles(f => f.filter(x => x !== id)); await deleteFile(id); }}
          />
        )}
          </>
        )}

        {mobile && (
          <Keypad
            value={raw}
            onChange={setRaw}
            onDone={() => save()}
            doneLabel={value ? `Save ${money(value, currency)}` : "Save"}
            disabled={!value}
          />
        )}

      </div>

      <div className={cx("sticky bottom-0 items-center gap-2 border-t border-border bg-surface px-4 py-3 safe-bottom sm:px-5", mobile && !editing ? "hidden" : "flex")}>
        {editing ? (
          <Button
            type="button" variant="ghost" className="text-danger"
            onClick={async () => {
              if (await confirm({ title: "Delete this entry?", body: time ? `${money(Number(editing.amount), editing.currency)} · ${day} ${niceTime(time)}` : `${money(Number(editing.amount), editing.currency)} · ${day}`, ok: "Delete", danger: true })) {
                deleteTransaction(editing.id);
                toast("Entry deleted");
                closeTx();
              }
            }}
          >
            <Trash2 size={14} /> Delete
          </Button>
        ) : (
          <Button type="button" variant="ghost" onClick={() => save(true)} title="Save this one and start another">Save + another</Button>
        )}
        <span className="flex-1" />
        <Button type="submit" variant="primary" className="h-11 min-w-36 text-[15px]">
          {editing ? "Save" : value ? `Save ${money(value, currency)}` : kind === "expense" ? "Save" : "Save"}
        </Button>
      </div>
    </form>
  );
}
