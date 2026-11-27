import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Loader2, Sparkles } from "lucide-react";
import { Page } from "../components/shell";
import { Amount } from "../components/amount";
import { Button, Panel, cx, toast } from "../components/ui";
import { addTransaction, categoriesByUse } from "../lib/actions";
import { aiReady, understand } from "../lib/ai";
import { aiMessage } from "../lib/gemini";
import { today as todayFn } from "../lib/dates";
import { catEmoji, money as fmtMoney, parseAmount } from "../lib/money";
import { parseLine } from "../lib/parse";
import { useSettings } from "../lib/store";

/**
 * /add — the way other apps and the phone's share sheet hand Kobo an entry.
 *
 *   …/kobo/add?amount=5000&note=fuel&kind=expense&category=Transport
 *   …/kobo/add?text=fuel%2015k%20yesterday     (one line, parsed)
 *
 * A bookmarklet, a Cadence task, Selah, or Android's "share to" all end up here.
 */
export function CapturePage() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const s = useSettings();
  const text = params.get("text") ?? params.get("title") ?? "";
  const guess = useMemo(() => (text ? parseLine(text) : null), [text]);

  const [kind, setKind] = useState<"expense" | "income">((params.get("kind") as "income") === "income" ? "income" : guess?.kind ?? "expense");
  const [raw, setRaw] = useState(params.get("amount") ?? (guess?.amount ? String(guess.amount) : ""));
  const [category, setCategory] = useState(params.get("category") ?? guess?.category ?? "");
  const [note, setNote] = useState(params.get("note") ?? guess?.note ?? text);
  const [day, setDay] = useState(params.get("day") ?? guess?.day ?? todayFn());
  const [busy, setBusy] = useState(false);
  const value = parseAmount(raw);
  const cats = useMemo(() => categoriesByUse(kind).slice(0, 8), [kind]);

  // Nothing at all was passed, so there's nothing to confirm: go to the normal sheet.
  useEffect(() => { if (!text && !params.get("amount")) nav("/transactions?add=expense", { replace: true }); }, [text, params, nav]);

  const ask = async () => {
    setBusy(true);
    try {
      const got = await understand(text || note);
      if (got.amount) setRaw(String(got.amount));
      if (got.category) setCategory(got.category);
      if (got.note) setNote(got.note);
      if (got.day) setDay(got.day);
      setKind(got.kind);
    } catch (e) {
      toast(aiMessage(e), { tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page>
      <h1 className="mb-1 text-3xl">Add this?</h1>
      <p className="mb-5 text-[13px] text-muted">Handed to Kobo from somewhere else. Check it and save.</p>
      <Panel>
        <div className="mb-3 flex rounded-xl bg-surface-2 p-1">
          {(["expense", "income"] as const).map(k => (
            <button key={k} onClick={() => { setKind(k); setCategory(""); }}
              className={cx("flex-1 rounded-lg py-2 text-[14px] font-medium", kind === k ? cx("bg-surface shadow-soft", k === "expense" ? "text-danger" : "text-success") : "text-muted")}>
              {k === "expense" ? "Money out" : "Money in"}
            </button>
          ))}
        </div>
        <Amount raw={raw} setRaw={setRaw} currency={s.base} tone={kind} autoFocus />
        <div className="mt-3 grid grid-cols-4 gap-1.5">
          {cats.map(c => (
            <button key={c} onClick={() => setCategory(category === c ? "" : c)} aria-pressed={category === c}
              className={cx("flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-xl border px-1 py-1.5 text-center",
                category === c ? "border-accent bg-accent-soft" : "border-border")}>
              <span className="text-[19px] leading-none" aria-hidden>{catEmoji(c, kind)}</span>
              <span className="line-clamp-2 text-[10.5px] leading-tight text-muted">{c}</span>
            </button>
          ))}
        </div>
        <input value={note} onChange={e => setNote(e.target.value)} aria-label="Note" placeholder="Note" className="field mt-3 h-11" />
        <input type="date" value={day} max={todayFn()} onChange={e => setDay(e.target.value)} aria-label="Date" className="field mt-2 h-11" />
        <div className="mt-4 flex items-center gap-2">
          {aiReady() && !value && (
            <Button variant="ghost" onClick={() => void ask()} disabled={busy}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} Let AI read it
            </Button>
          )}
          <span className="flex-1" />
          <Button variant="ghost" onClick={() => nav("/")}>Cancel</Button>
          <Button
            variant="primary"
            onClick={() => {
              if (!value) { toast("Enter an amount", { tone: "error" }); return; }
              addTransaction({ kind, amount: value, category, note, day });
              toast(`${kind === "expense" ? "Money out" : "Money in"}: ${fmtMoney(value, s.base)}`);
              nav("/transactions");
            }}
          >
            Save
          </Button>
        </div>
      </Panel>
    </Page>
  );
}
