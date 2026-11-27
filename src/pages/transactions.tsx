import { useEffect, useMemo, useState } from "react";
import { Download, Loader2, Search, Sparkles, Upload } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { Page } from "../components/shell";
import { Button, Empty, Modal, MonthNav, Panel, Segmented, cx, toast } from "../components/ui";
import { addTransaction, categoryList } from "../lib/actions";
import { aiReady, understandMany } from "../lib/ai";
import { aiMessage } from "../lib/gemini";
import { convert, METHODS, catEmoji, methodLabel, money as fmtMoney } from "../lib/money";
import { monthLabel, monthOf, niceDay, niceTime, thisMonth } from "../lib/dates";
import { describeParsed, parseLines, type Parsed } from "../lib/parse";
import { transactionsCsv } from "../lib/io";
import { useColl, useSettings } from "../lib/store";
import { editTx, openTx } from "../lib/ui-state";
import type { Transaction } from "../lib/model";

export function TransactionsPage() {
  const [params, setParams] = useSearchParams();
  const [month, setMonth] = useState(thisMonth());
  const [kind, setKind] = useState<"all" | "expense" | "income">("all");
  const [category, setCategory] = useState("");
  const [method, setMethod] = useState("");
  const [q, setQ] = useState("");
  const [typing, setTyping] = useState(false);
  const s = useSettings();
  const rows = useColl("transactions");
  const money = (v: number, c = s.base) => fmtMoney(v, c);

  // The installed app's shortcuts and links from other apps open straight into a new entry.
  useEffect(() => {
    const add = params.get("add");
    if (add === "expense" || add === "income") {
      openTx({ kind: add });
      params.delete("add");
      setParams(params, { replace: true });
    }
  }, [params, setParams]);

  const list = useMemo(() => rows
    .filter(t => monthOf(t.day) === month
      && (kind === "all" || t.kind === kind)
      && (!category || t.category === category)
      && (!method || t.method === method)
      && (!q || `${t.note ?? ""} ${t.category}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => `${b.day}${b.time ?? "99:99"}`.localeCompare(`${a.day}${a.time ?? "99:99"}`)),
    [rows, month, kind, category, method, q]);

  const byDay = useMemo(() => {
    const m = new Map<string, Transaction[]>();
    for (const t of list) m.set(t.day, [...(m.get(t.day) ?? []), t]);
    return [...m];
  }, [list]);

  const net = (ts: Transaction[]) => ts.reduce((a, t) =>
    a + (convert(Number(t.amount), t.currency, s.base, s.rates) ?? 0) * (t.kind === "income" ? 1 : -1), 0);
  const monthNet = net(list);

  return (
    <Page>
      <MonthNav month={month} onChange={setMonth} label={monthLabel(month)}
        right={<span className={cx("text-[13px] font-medium tabular", monthNet >= 0 ? "text-success" : "")}>{fmtMoney(monthNet, s.base, { sign: true })}</span>} />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented value={kind} onChange={setKind} size="sm" options={[{ value: "all", label: "All" }, { value: "expense", label: "Out" }, { value: "income", label: "In" }]} />
        <select value={category} onChange={e => setCategory(e.target.value)} aria-label="Category" className="field h-8 w-auto py-0 text-[13px]">
          <option value="">Any category</option>
          {[...categoryList("expense"), ...categoryList("income")].map(c => <option key={c}>{c}</option>)}
        </select>
        <select value={method} onChange={e => setMethod(e.target.value)} aria-label="Paid by" className="field h-8 w-auto py-0 text-[13px]">
          <option value="">Any method</option>
          {METHODS.map(([k, l]) => <option key={k} value={k}>{l.split(" (")[0]}</option>)}
        </select>
        <div className="relative min-w-40 flex-1">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search notes" aria-label="Search entries" className="field h-8 py-0 pl-8 text-[13px]" />
        </div>
        <Button size="sm" variant="ghost" onClick={() => setTyping(true)}>Type several</Button>
        <Button size="sm" variant="ghost" onClick={() => transactionsCsv(list, month)} title={`Save ${monthLabel(month)} as a spreadsheet`}>
          <Download size={14} /> CSV
        </Button>
        <Link to="/import" className="flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] text-muted hover:bg-surface-2 hover:text-fg">
          <Upload size={14} /> Import
        </Link>
      </div>

      {!list.length ? (
        <Empty title={rows.length ? "Nothing here" : "No entries yet"}>
          {rows.length
            ? <>Nothing in {monthLabel(month)} matches. Try another month or clear the filters.</>
            : <>Record what you spend as it happens. Tap <b>Money out</b>, type the amount the way you say it (“5k”), pick a category, done.</>}
        </Empty>
      ) : (
        <div className="space-y-3">
          {byDay.map(([day, ts]) => {
            const dayNet = net(ts);
            return (
              <section key={day} className="overflow-hidden rounded-2xl border border-border bg-surface">
                <h3 className="flex items-center bg-surface-2/60 px-4 py-1.5 text-[12px] font-medium text-muted">
                  {niceDay(day)}
                  <span className="flex-1" />
                  <span className={cx("tabular", dayNet >= 0 && "text-success")}>{fmtMoney(dayNet, s.base, { sign: true })}</span>
                </h3>
                <ul className="divide-y divide-border">
                  {ts.map(t => (
                    <li key={t.id}>
                      <button onClick={() => editTx(t.id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-surface-2">
                        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-2" aria-hidden>{catEmoji(t.category, t.kind)}</span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13.5px]">{t.note || t.category}</p>
                          <p className="truncate text-[11px] text-faint">
                            {[t.note ? t.category : "", methodLabel(t.method), niceTime(t.time), t.files.length ? "receipt" : ""].filter(Boolean).join(" · ")}
                          </p>
                        </div>
                        <span className={cx("text-[14px] font-medium tabular", t.kind === "income" && "text-success")}>
                          {t.kind === "income" ? "+" : "−"}{money(Number(t.amount), t.currency)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      <TypeSeveral open={typing} onClose={() => setTyping(false)} />
    </Page>
  );
}

/**
 * Typing or pasting several entries at once. Kobo's own parser reads each line; where it
 * can't, and you've added a Gemini key, the AI has a go at the leftovers.
 */
function TypeSeveral({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useSettings();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const lines = useMemo(() => text.split(/\n+/).map(l => l.trim()).filter(Boolean), [text]);
  const parsed = useMemo(() => (text.trim() ? parseLines(text) : []), [text]);
  const ready = parsed.filter(p => p.amount);
  // The lines Kobo's own parser couldn't find an amount in, kept with their original text.
  const stuck = parsed.map((p, i) => ({ p, line: lines[i] ?? "" })).filter(x => !x.p.amount);

  const saveAll = (rows: Parsed[]) => {
    for (const p of rows) {
      if (!p.amount) continue;
      addTransaction({ kind: p.kind, amount: p.amount, category: p.category ?? "", method: p.method, day: p.day, note: p.note || null });
    }
    toast(`${rows.length} ${rows.length === 1 ? "entry" : "entries"} saved`);
    setText("");
    onClose();
  };

  const askAi = async () => {
    setBusy(true);
    try {
      const drafts = await understandMany(stuck.map(x => x.line));
      const made = drafts.filter(d => d.amount);
      for (const d of made) {
        addTransaction({ kind: d.kind, amount: d.amount!, currency: d.currency ?? s.base, category: d.category ?? "", method: d.method, day: d.day ?? undefined, note: d.note });
      }
      saveAll(ready);
      if (made.length) toast(`${made.length} more read by AI`);
    } catch (e) {
      toast(aiMessage(e), { tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Type several" wide>
      <p className="mb-3 text-[13px] text-muted">
        One entry a line, the way you'd say it: <i>fuel 15k yesterday</i>, <i>salary 450k</i>, <i>nepa 20k transfer</i>.
      </p>
      <textarea
        autoFocus value={text} onChange={e => setText(e.target.value)} rows={6}
        placeholder={"fuel 15k yesterday\nsuya 3k cash\nsalary 450k"}
        className="field font-mono text-[13px]"
        aria-label="Entries, one per line"
      />
      {parsed.length > 0 && (
        <Panel title={`${ready.length} ready${stuck.length ? `, ${stuck.length} unclear` : ""}`} className="mt-3">
          <ul className="space-y-1.5 text-[12.5px]">
            {parsed.map((p, i) => (
              <li key={i} className={cx("flex items-baseline gap-2", !p.amount && "text-faint")}>
                <span className="w-4 shrink-0 text-faint tabular">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate">{p.note || "(no note)"}</span>
                <span className="shrink-0">{p.amount ? describeParsed(p, v => fmtMoney(v, s.base)) : "couldn't find an amount"}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <div className="mt-4 flex items-center gap-2">
        {stuck.length > 0 && aiReady() && (
          <Button type="button" variant="ghost" onClick={() => void askAi()} disabled={busy}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} Let AI read the unclear ones
          </Button>
        )}
        <span className="flex-1" />
        <Button type="button" onClick={onClose}>Cancel</Button>
        <Button type="button" variant="primary" disabled={!ready.length} onClick={() => saveAll(ready)}>
          Save {ready.length || ""}
        </Button>
      </div>
    </Modal>
  );
}
