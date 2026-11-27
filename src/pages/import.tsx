import { useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { AlertTriangle, ArrowRight, Check, FileUp, Upload } from "lucide-react";
import { Page } from "../components/shell";
import { Button, Note, Panel, Segmented, cx, toast } from "../components/ui";
import { CURRENCIES, METHODS, money as fmtMoney } from "../lib/money";
import { plainDay } from "../lib/dates";
import { describeBackup, importBackup, readBackup, type SelahBackup } from "../lib/import-selah";
import {
  type CsvMapping, commitRows, guessMapping, mappingLooksUsable, parseCsv,
  readRows, savedMapping, saveMapping,
} from "../lib/import-csv";
import { useSettings } from "../lib/store";

/** Bringing money in from somewhere else: a Selah or Kobo backup, or a bank statement. */
export function ImportPage() {
  const [tab, setTab] = useState<"backup" | "csv">("backup");
  return (
    <Page>
      <h1 className="mb-1 text-3xl">Import</h1>
      <p className="mb-5 text-[13px] text-muted">Nothing is saved until you say so, and you see what will land first.</p>
      <div className="mb-5">
        <Segmented value={tab} onChange={setTab} options={[{ value: "backup", label: "Backup file" }, { value: "csv", label: "Bank statement" }]} />
      </div>
      {tab === "backup" ? <BackupImport /> : <CsvImport />}
    </Page>
  );
}

// ── A Selah or Kobo backup ─────────────────────────────────────────────────

function BackupImport() {
  const [file, setFile] = useState<{ name: string; body: SelahBackup } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<ReturnType<typeof importBackup> | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const summary = file ? describeBackup(file.body) : null;

  const pick = async (f: File) => {
    setError(null); setDone(null); setFile(null);
    try { setFile({ name: f.name, body: readBackup(await f.text()) }); }
    catch (e) { setError(e instanceof Error ? e.message : "Kobo couldn't read that file."); }
  };

  return (
    <div className="space-y-4">
      <Panel title="From Selah, or from a Kobo backup">
        <p className="mb-3 text-[13px] text-muted">
          In Selah: <b>Budget → Settings → Money backup → Save backup</b>. That file holds every entry, budget, savings place, loan and repayment, with your currency, rates and categories. Pick it here.
        </p>
        <input ref={picker} type="file" accept=".json,application/json" hidden
          onChange={e => { const f = e.target.files?.[0]; if (f) void pick(f); e.target.value = ""; }} />
        <Button variant="primary" onClick={() => picker.current?.click()}><FileUp size={15} /> Choose a backup file</Button>
      </Panel>

      {error && <Note tone="danger"><AlertTriangle size={14} className="mt-px shrink-0" /><span>{error}</span></Note>}

      {file && summary && !done && (
        <Panel title={`What's in ${file.name}`}>
          <ul className="mb-4 grid grid-cols-2 gap-x-4 gap-y-1 text-[13px] sm:grid-cols-3">
            <Row label="Entries" value={summary.transactions} />
            <Row label="Budgets" value={summary.budgets} />
            <Row label="Savings places" value={summary.places} />
            <Row label="Savings entries" value={summary.entries} />
            <Row label="Loans & owing" value={summary.loans} />
            <Row label="Repayments" value={summary.payments} />
          </ul>
          {summary.from && <p className="mb-3 text-[12.5px] text-muted">Covering {plainDay(summary.from)} to {plainDay(summary.to!)}{summary.base ? ` · main currency ${summary.base}` : ""}.</p>}
          <Note tone="accent">
            <span>
              Importing the same file twice is safe: each row keeps its original id, so a second run updates the same records instead of making copies.
              Times are read in Lagos time, the way Selah recorded them.
            </span>
          </Note>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setFile(null)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => {
                const counts = importBackup(file.body);
                setDone(counts);
                toast("Imported", { sub: `${counts.transactions} entries, ${counts.loans} loans, ${counts.places} savings places` });
              }}
            >
              Import it <ArrowRight size={15} />
            </Button>
          </div>
        </Panel>
      )}

      {done && (
        <Panel title="Done">
          <ul className="mb-4 grid grid-cols-2 gap-x-4 gap-y-1 text-[13px] sm:grid-cols-3">
            <Row label="Entries" value={done.transactions} />
            <Row label="Budgets" value={done.budgets} />
            <Row label="Savings places" value={done.places} />
            <Row label="Savings entries" value={done.entries} />
            <Row label="Loans & owing" value={done.loans} />
            <Row label="Repayments" value={done.payments} />
          </ul>
          <p className="text-[13px] text-muted">
            It's on this device now, and in your Drive at the next sync. Have a look at the <Link to="/" className="text-accent underline">overview</Link> and
            check a month you remember well before you delete anything in Selah.
          </p>
        </Panel>
      )}
    </div>
  );
}

const Row = ({ label, value }: { label: string; value: number }) => (
  <li className="flex items-baseline gap-2"><span className="text-muted">{label}</span><span className="flex-1 border-b border-dashed border-border" /><b className="tabular">{value}</b></li>
);

// ── A bank statement ───────────────────────────────────────────────────────

function CsvImport() {
  const s = useSettings();
  const [rows, setRows] = useState<string[][] | null>(null);
  const [map, setMap] = useState<CsvMapping | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [currency, setCurrency] = useState(s.base);
  const [method, setMethod] = useState("transfer");
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [saved, setSaved] = useState<number | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const header = rows?.[0] ?? [];
  const parsed = useMemo(() => (rows && map ? readRows(rows, map) : []), [rows, map]);
  const usable = parsed.filter(r => !r.problem);
  const duplicates = usable.filter(r => r.duplicateOf);

  const pick = async (f: File) => {
    setError(null); setSaved(null);
    try {
      const grid = parseCsv(await f.text());
      const guessed = savedMapping(grid[0]) ?? guessMapping(grid[0]);
      setRows(grid);
      setMap(guessed);
      // Everything readable is ticked to start with, minus anything that looks already recorded.
      const ready = readRows(grid, guessed);
      setPicked(new Set(ready.map((r, i) => (!r.problem && !r.duplicateOf ? i : -1)).filter(i => i >= 0)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Kobo couldn't read that file.");
    }
  };

  const chosen = parsed.filter((r, i) => picked.has(i) && !r.problem && (!skipDuplicates || !r.duplicateOf));

  return (
    <div className="space-y-4">
      <Panel title="A statement from your bank">
        <p className="mb-3 text-[13px] text-muted">
          Export your statement as CSV from your bank's app, then pick it here. Kobo reads the header, guesses which column is which, and you fix the guess once — the next statement from the same bank is remembered.
        </p>
        <input ref={picker} type="file" accept=".csv,text/csv,text/plain" hidden
          onChange={e => { const f = e.target.files?.[0]; if (f) void pick(f); e.target.value = ""; }} />
        <Button variant="primary" onClick={() => picker.current?.click()}><Upload size={15} /> Choose a CSV file</Button>
      </Panel>

      {error && <Note tone="danger"><AlertTriangle size={14} className="mt-px shrink-0" /><span>{error}</span></Note>}

      {rows && map && (
        <>
          <Panel title="Which column is which">
            <div className="grid gap-2 sm:grid-cols-2">
              <Picker label="Date" header={header} value={map.date} onChange={v => setMap({ ...map, date: v })} />
              <Picker label="Description" header={header} value={map.note} onChange={v => setMap({ ...map, note: v })} />
              <Picker label="Amount (one column)" header={header} value={map.amount} onChange={v => setMap({ ...map, amount: v })} />
              <Picker label="Money out (debit)" header={header} value={map.debit} onChange={v => setMap({ ...map, debit: v })} />
              <Picker label="Money in (credit)" header={header} value={map.credit} onChange={v => setMap({ ...map, credit: v })} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-4 text-[13px]">
              <label className="flex items-center gap-2">
                Dates are
                <select value={map.dayFirst ? "dmy" : "mdy"} onChange={e => setMap({ ...map, dayFirst: e.target.value === "dmy" })} className="field h-8 w-auto py-0 text-[12.5px]">
                  <option value="dmy">day/month/year</option>
                  <option value="mdy">month/day/year</option>
                </select>
              </label>
              {map.amount >= 0 && map.debit < 0 && map.credit < 0 && (
                <label className="flex items-center gap-2">
                  A positive amount means
                  <select value={map.positiveIsIncome ? "in" : "out"} onChange={e => setMap({ ...map, positiveIsIncome: e.target.value === "in" })} className="field h-8 w-auto py-0 text-[12.5px]">
                    <option value="in">money in</option>
                    <option value="out">money out</option>
                  </select>
                </label>
              )}
            </div>
            {!mappingLooksUsable(map) && (
              <div className="mt-3"><Note tone="danger"><span>Kobo needs at least a date column and one amount column (or a debit and credit pair).</span></Note></div>
            )}
          </Panel>

          <Panel title={`${usable.length} row${usable.length === 1 ? "" : "s"} read`} action={
            <span className="text-[12px] text-muted">{chosen.length} ticked</span>
          }>
            <div className="mb-3 flex flex-wrap items-center gap-3 text-[13px]">
              <label className="flex items-center gap-2">
                Currency
                <select value={currency} onChange={e => setCurrency(e.target.value)} className="field h-8 w-auto py-0 text-[12.5px]">
                  {CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-2">
                Paid by
                <select value={method} onChange={e => setMethod(e.target.value)} className="field h-8 w-auto py-0 text-[12.5px]">
                  {METHODS.map(([k, l]) => <option key={k} value={k}>{l.split(" (")[0]}</option>)}
                </select>
              </label>
              {duplicates.length > 0 && (
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={skipDuplicates} onChange={e => setSkipDuplicates(e.target.checked)} className="size-4 accent-[var(--accent)]" />
                  Leave out {duplicates.length} that look already recorded
                </label>
              )}
            </div>

            <div className="max-h-96 overflow-y-auto rounded-xl border border-border">
              <table className="w-full text-[12.5px]">
                <thead className="sticky top-0 bg-surface-2 text-left text-muted">
                  <tr>
                    <th className="w-8 py-1.5 pl-2"></th>
                    <th className="py-1.5 font-medium">Date</th>
                    <th className="font-medium">Description</th>
                    <th className="pr-2 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.map((r, i) => (
                    <tr key={i} className={cx("border-t border-border", r.problem && "text-faint", r.duplicateOf && skipDuplicates && "opacity-50")}>
                      <td className="py-1.5 pl-2">
                        {!r.problem && (
                          <input
                            type="checkbox"
                            checked={picked.has(i) && (!skipDuplicates || !r.duplicateOf)}
                            disabled={!!r.duplicateOf && skipDuplicates}
                            onChange={e => {
                              const next = new Set(picked);
                              if (e.target.checked) next.add(i); else next.delete(i);
                              setPicked(next);
                            }}
                            aria-label={`Include ${r.note || "this row"}`}
                            className="size-4 accent-[var(--accent)]"
                          />
                        )}
                      </td>
                      <td className="py-1.5 tabular">{r.day || "—"}</td>
                      <td className="max-w-[22rem] truncate">
                        {r.note || <i className="text-faint">no description</i>}
                        {r.problem && <span className="ml-2 text-[11px] text-warning">{r.problem}</span>}
                        {r.duplicateOf && <span className="ml-2 text-[11px] text-faint">already recorded</span>}
                      </td>
                      <td className={cx("pr-2 text-right tabular", r.kind === "income" && "text-success")}>
                        {r.amount ? `${r.kind === "income" ? "+" : "−"}${fmtMoney(r.amount, currency)}` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="mt-3 text-[12px] text-muted">
              Everything lands under <b>Other</b> until you give it a category — open Entries afterwards and tap through them, or let the categories follow next time you repeat one.
            </p>

            <div className="mt-4 flex items-center justify-end gap-2">
              <Button variant="ghost" onClick={() => { setRows(null); setMap(null); }}>Start again</Button>
              <Button
                variant="primary"
                disabled={!chosen.length}
                onClick={() => {
                  const n = commitRows(chosen, { currency, method });
                  saveMapping(header, map);
                  setSaved(n);
                  setRows(null); setMap(null);
                  toast(`${n} ${n === 1 ? "entry" : "entries"} imported`, { sub: "The column mapping is remembered for this bank." });
                }}
              >
                Import {chosen.length || ""}
              </Button>
            </div>
          </Panel>
        </>
      )}

      {saved !== null && (
        <Note tone="accent">
          <Check size={14} className="mt-px shrink-0" />
          <span>{saved} {saved === 1 ? "entry" : "entries"} imported. Give them categories under <Link to="/transactions" className="underline">Entries</Link>.</span>
        </Note>
      )}
    </div>
  );
}

function Picker({ label, header, value, onChange }: { label: string; header: string[]; value: number; onChange: (v: number) => void }) {
  return (
    <label className="text-[12px] font-medium text-muted">
      {label}
      <select value={value} onChange={e => onChange(Number(e.target.value))} className="field mt-1 h-10 text-[13px]">
        <option value={-1}>— not in this file —</option>
        {header.map((h, i) => <option key={i} value={i}>{h.trim() || `Column ${i + 1}`}</option>)}
      </select>
    </label>
  );
}
