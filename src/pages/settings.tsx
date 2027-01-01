import { useEffect, useState } from "react";
import { Link } from "react-router";
import {
  AlertTriangle, Bell, Check, Cloud, Download, ExternalLink, Fingerprint, Loader2, Lock, Plus,
  Percent, RefreshCw, RotateCcw, Share2, Sparkles, Trash2, Upload, X,
} from "lucide-react";
import { Page } from "../components/shell";
import { Button, Modal, Note, Panel, Popover, Toggle, cx, toast, useConfirm } from "../components/ui";
import { addCategory, builtInNames, categoryList, removeCategory, renameCategory, restoreCategory, setCategoryEmoji } from "../lib/actions";
import { EMOJIS } from "../lib/emojis";
import { aiMessage, AI_STUDIO_URL, checkKey, KEY_PROBLEM, MODELS } from "../lib/gemini";
import { clientId, connect, setClientId, signOut, useGoogle } from "../lib/google";
import { folderUrl } from "../lib/drive";
import { idb } from "../lib/idb";
import { talkToLifeOs } from "../lib/lifeos";
import { downloadBackup } from "../lib/io";
import { biometricAvailable, biometricOn, clearPin, disableBiometric, enableBiometric, hasPin, setPin } from "../lib/lock";
import { askPermission, canNotify } from "../lib/notify";
import { fetchRates, RatesError, setManualRate } from "../lib/rates";
import { CURRENCIES, catEmoji, convert, money as fmtMoney, parseAmount } from "../lib/money";
import { getTheme, setTheme, type Theme } from "../lib/theme";
import { hapticsOn, setHaptics } from "../lib/haptics";
import { forgetSyncMeta, syncNow, useSync } from "../lib/sync";
import { setSettings, useSettings } from "../lib/store";

export function SettingsPage() {
  const s = useSettings();
  return (
    <Page>
      <h1 className="mb-5 text-3xl">Settings</h1>
      <div className="space-y-5">
        <MoneyCard />
        <IncomeCard />
        <ExtraCard />
        <RatesCard />
        <CategoriesCard />
        <GoogleCard />
        <LockCard />
        <RemindersCard />
        <AiCard />
        <LifeOsCard />
        <DataCard />
        <AboutCard />
      </div>
      <p className="mt-8 text-center text-[11px] text-faint">Kobo · {s.base} · built {__APP_VERSION__}</p>
    </Page>
  );
}

/** What comes in each month: the one figure the forecast cannot work without. */
/** What happens when money arrives that the plan never expected. */
function ExtraCard() {
  const s = useSettings();
  const [small, setSmall] = useState(s.smallGift ? String(s.smallGift) : "");
  return (
    <Panel title="When something extra comes in">
      <p className="mb-3 text-[12px] text-muted">
        A gift, side work, a bonus. Your <Link to="/plan" className="text-accent underline">plan's</Link> shares
        apply to it just as they do to a salary — <Link to="/split" className="text-accent underline">split it here</Link> when
        it lands.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-[12px] font-medium text-muted">
          Hold back for tax
          <span className="relative mt-1 flex items-center">
            <input
              defaultValue={s.taxShare ? String(Math.round(s.taxShare * 1000) / 10) : ""}
              inputMode="decimal" placeholder="0" aria-label="Share of earned extra income to hold back for tax"
              onBlur={e => {
                const v = Number(e.target.value.trim());
                setSettings({ taxShare: Number.isFinite(v) && v > 0 ? Math.min(1, v / 100) : 0 });
              }}
              className="field h-11 pr-7 tabular"
            />
            <Percent size={13} className="absolute right-2.5 text-faint" />
          </span>
          <span className="mt-1 block text-[11px] font-normal text-faint">
            Only on money you earned. A gift isn't taxed, and neither is your own money coming back.
          </span>
        </label>
        <label className="text-[12px] font-medium text-muted">
          Small gifts, left alone
          <input
            value={small} onChange={e => setSmall(e.target.value)}
            onBlur={() => setSettings({ smallGift: parseAmount(small) ?? 0 })}
            inputMode="decimal" placeholder="none" aria-label="Small gift limit"
            className="field mt-1 h-11 tabular"
          />
          <span className="mt-1 block text-[11px] font-normal text-faint">
            A gift at or under this is simply yours. Set it to nothing to split everything.
          </span>
        </label>
      </div>
    </Panel>
  );
}

function IncomeCard() {
  const s = useSettings();
  const [raw, setRaw] = useState(s.income ? String(s.income) : "");
  const value = parseAmount(raw);
  const inBase = value && s.incomeCurrency !== s.base ? convert(value, s.incomeCurrency, s.base, s.rates) : null;
  return (
    <Panel title="What comes in">
      <p className="mb-3 text-[12px] text-muted">
        Roughly what you expect each month. Kobo uses it to look ahead — which months are tight, and when the balance
        dips — on the <Link to="/forecast" className="text-accent underline">forecast</Link>. It is never treated as money received:
        only what you record is that.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 text-[12px] font-medium text-muted">
          Each month
          <input
            inputMode="decimal" value={raw} aria-label="Monthly income"
            onChange={e => setRaw(e.target.value)}
            onBlur={() => setSettings({ income: parseAmount(raw) ?? 0 })}
            placeholder="e.g. 250k"
            className="field mt-1 h-11 tabular"
          />
        </label>
        <label className="text-[12px] font-medium text-muted">
          Paid in
          <select
            value={s.incomeCurrency}
            onChange={e => setSettings({ incomeCurrency: e.target.value })}
            aria-label="Income currency"
            className="field mt-1 h-11 w-28"
          >
            {CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.code}</option>)}
          </select>
        </label>
        <label className="text-[12px] font-medium text-muted">
          Payday
          <select
            value={s.payday}
            onChange={e => setSettings({ payday: Number(e.target.value) })}
            aria-label="Day of the month you are paid"
            className="field mt-1 h-11 w-28"
          >
            <option value={0}>not sure</option>
            {Array.from({ length: 31 }, (_, i) => i + 1).map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        </label>
      </div>
      {inBase !== null && (
        <p className="mt-2 text-[12px] text-muted">
          About {fmtMoney(inBase, s.base)} a month at your rate — so the forecast moves when the rate does, rather than needing typing again.
        </p>
      )}
    </Panel>
  );
}

function MoneyCard() {
  const s = useSettings();
  const [theme, setT] = useState<Theme>(getTheme());
  return (
    <Panel title="Money and look">
      <label className="block text-[13px]">
        <span className="font-medium">Main currency</span>
        <p className="mb-1.5 text-[12px] text-muted">Totals, budgets and charts are shown in this. Each entry keeps the currency it was in.</p>
        <select value={s.base} onChange={e => setSettings({ base: e.target.value })} className="field h-11 max-w-xs">
          {CURRENCIES.map(c => <option key={c.code} value={c.code}>{c.symbol} {c.name} ({c.code})</option>)}
        </select>
      </label>
      <label className="mt-4 flex items-center gap-2 text-[13px]">
        <Toggle on={hapticsOn()} onChange={setHaptics} label="Buzz when you tap" />
        Buzz when you tap
        <span className="text-[11.5px] text-faint">(phones only)</span>
      </label>
      <label className="mt-4 block text-[13px]">
        <span className="font-medium">Theme</span>
        <select value={theme} onChange={e => { const t = e.target.value as Theme; setT(t); setTheme(t); }} className="field mt-1.5 h-11 max-w-xs">
          <option value="system">Follow the device</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </label>
    </Panel>
  );
}

function RatesCard() {
  const s = useSettings();
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    setBusy(true);
    try {
      const n = await fetchRates();
      toast(n ? `${n} rate${n === 1 ? "" : "s"} updated` : "Rates are already today's");
    } catch (e) {
      toast(e instanceof RatesError ? e.message : "Couldn't fetch the rates", { tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel
      title={`Exchange rates (${s.base === "NGN" ? "₦" : s.base} per unit)`}
      action={<Button size="sm" variant="ghost" onClick={() => void refresh()} disabled={busy}><RefreshCw size={13} className={busy ? "animate-spin" : ""} /> Update</Button>}
    >
      <p className="mb-3 text-[12px] text-muted">
        Fetched once a day from open.er-api.com, straight from this device — nothing about you is sent.
        {s.ratesUpdated ? ` Last updated ${new Date(s.ratesUpdated).toLocaleString("en-NG")}.` : ""}
        {" "}The rate you actually get can differ, so type your own and Kobo keeps it.
      </p>
      <label className="mb-3 flex items-center gap-2 text-[13px]">
        <Toggle on={s.ratesAuto} onChange={v => setSettings({ ratesAuto: v })} label="Fetch the daily rates" />
        Fetch the daily rates
      </label>
      <ul className="grid gap-2 sm:grid-cols-2">
        {CURRENCIES.filter(c => c.code !== s.base).map(c => (
          <li key={c.code} className="flex items-center gap-2 text-[13px]">
            <span className="w-12 font-medium">{c.code}</span>
            <span className="text-faint">1 {c.symbol} =</span>
            <input
              key={`${c.code}:${s.rates[c.code] ?? ""}`}
              defaultValue={s.rates[c.code] ?? ""}
              inputMode="decimal"
              aria-label={`${s.base} per ${c.code}`}
              onBlur={e => {
                const v = Number(e.target.value.replace(/,/g, ""));
                if (v > 0 && v !== s.rates[c.code]) setManualRate(c.code, v);
              }}
              className="h-8 w-28 rounded-lg border border-border bg-surface px-2 text-right tabular"
            />
            {s.manualRates[c.code]
              ? <button onClick={() => setManualRate(c.code, null)} className="text-[11px] text-accent">yours · use daily</button>
              : <span className="text-[11px] text-faint">daily</span>}
          </li>
        ))}
      </ul>
      {s.rates.USD && <p className="mt-3 text-[11px] text-faint">So $100 is {fmtMoney(100 * s.rates.USD, s.base)}.</p>}
    </Panel>
  );
}

function CategoriesCard() {
  const s = useSettings();
  const [kind, setKind] = useState<"expense" | "income">("expense");
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("🏷️");
  const [editing, setEditing] = useState<string | null>(null); // the category being renamed
  const [draft, setDraft] = useState("");
  const saveRename = () => { if (editing) renameCategory(kind, editing, draft); setEditing(null); };
  const list = categoryList(kind);
  const builtIn = builtInNames(kind);
  const hidden = s.hiddenCategories.filter(h => builtIn.includes(h));

  return (
    <Panel
      title="Your categories"
      action={
        <div className="flex rounded-full bg-surface-2 p-0.5 text-[12px]">
          {(["expense", "income"] as const).map(k => (
            <button key={k} onClick={() => setKind(k)} aria-pressed={kind === k}
              className={cx("rounded-full px-3 py-1", kind === k ? "bg-surface font-medium shadow-soft" : "text-muted")}>
              {k === "expense" ? "Out" : "In"}
            </button>
          ))}
        </div>
      }
    >
      <p className="mb-3 text-[12px] text-muted">Make them yours: tap the icon to change it, tap the name to rename it. Renaming moves entries that already use it. Removing one leaves those entries alone.</p>
      <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {list.map(c => {
          const own = !builtIn.includes(c);
          const keep = c === "Other" || c === "Other income";
          return (
            <li key={c} className="flex h-11 items-center gap-2 rounded-xl border border-border pl-2 pr-1">
              <Popover trigger={p => (
                <button {...p} onClick={p.toggle} aria-label={`Change the icon for ${c}`} className="grid size-8 place-items-center rounded-lg text-[18px] hover:bg-surface-2">
                  {catEmoji(c, kind)}
                </button>
              )}>
                {close => (
                  <div className="grid max-h-64 w-64 grid-cols-8 gap-0.5 overflow-y-auto p-1">
                    {EMOJIS.map(e => (
                      <button key={e} onClick={() => { setCategoryEmoji(c, e); close(); }} className="grid size-7 place-items-center rounded-md text-[17px] hover:bg-surface-2">{e}</button>
                    ))}
                  </div>
                )}
              </Popover>
              {editing === c
                ? <input autoFocus value={draft} onChange={e => setDraft(e.target.value)} maxLength={40} aria-label={`Rename ${c}`}
                    onKeyDown={e => { if (e.key === "Enter") saveRename(); if (e.key === "Escape") setEditing(null); }}
                    onBlur={saveRename} className="field h-8 min-w-0 flex-1 text-[13.5px]" />
                : keep
                  ? <span className="min-w-0 flex-1 truncate text-[13.5px]">{c}</span>
                  : <button onClick={() => { setEditing(c); setDraft(c); }} aria-label={`Rename ${c}`}
                      className="min-w-0 flex-1 truncate rounded-lg px-1 py-1 text-left text-[13.5px] hover:bg-surface-2">{c}</button>}
              {own && <span className="rounded-full bg-accent-soft px-1.5 py-px text-[10px] font-medium text-accent-strong">yours</span>}
              {keep
                ? <span className="px-2 text-[10.5px] text-faint">always kept</span>
                : <button onClick={() => { removeCategory(kind, c); toast(own ? `“${c}” removed` : `“${c}” hidden`, { action: { label: "Undo", run: () => (own ? addCategory(kind, c) : restoreCategory(c)) } }); }}
                    aria-label={`Remove ${c}`} className="grid size-9 place-items-center rounded-lg text-faint hover:bg-danger/10 hover:text-danger">
                    <X size={16} />
                  </button>}
            </li>
          );
        })}
      </ul>
      <form onSubmit={e => { e.preventDefault(); const n = name.trim(); if (!n) return; addCategory(kind, n, emoji); setName(""); setEmoji("🏷️"); toast(`“${n}” added`); }}
        className="mt-3 flex items-center gap-2">
        <Popover trigger={p => (
          <button {...p} onClick={p.toggle} type="button" aria-label="Pick an icon" className="grid size-11 shrink-0 place-items-center rounded-xl border border-border text-[20px]">{emoji}</button>
        )}>
          {close => (
            <div className="grid max-h-64 w-64 grid-cols-8 gap-0.5 overflow-y-auto p-1">
              {EMOJIS.map(e => <button key={e} type="button" onClick={() => { setEmoji(e); close(); }} className="grid size-7 place-items-center rounded-md text-[17px] hover:bg-surface-2">{e}</button>)}
            </div>
          )}
        </Popover>
        <input value={name} onChange={e => setName(e.target.value)} maxLength={40} aria-label="New category"
          placeholder={kind === "expense" ? "New one, e.g. Tailoring, Pet care" : "New one, e.g. Rent received"} className="field h-11" />
        <Button type="submit" variant="primary" className="h-11" disabled={!name.trim()}><Plus size={15} /> Add</Button>
      </form>
      {hidden.length > 0 && (
        <div className="mt-4 border-t border-border pt-3">
          <p className="mb-1.5 text-[12px] font-medium text-muted">Hidden ({hidden.length}) · tap to bring back</p>
          <div className="flex flex-wrap gap-1.5">
            {hidden.map(c => (
              <button key={c} onClick={() => restoreCategory(c)} className="flex items-center gap-1.5 rounded-full border border-dashed border-border-strong px-2.5 py-1 text-[12px] text-muted hover:text-fg">
                <span aria-hidden>{catEmoji(c, kind)}</span> {c} <RotateCcw size={11} />
              </button>
            ))}
          </div>
        </div>
      )}
    </Panel>
  );
}

function GoogleCard() {
  const g = useGoogle();
  const sync = useSync();
  const s = useSettings();
  const confirm = useConfirm();
  const [id, setId] = useState(clientId());
  const [editing, setEditing] = useState(false);

  return (
    <Panel title="Google Drive">
      {g.account ? (
        <>
          <div className="flex items-center gap-3">
            {g.account.picture && <img src={g.account.picture} alt="" className="size-9 rounded-full" />}
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13.5px] font-medium">{g.account.name || g.account.email}</p>
              <p className="truncate text-[12px] text-muted">{g.account.email}</p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => void syncNow()}><RefreshCw size={13} className={sync.status === "syncing" ? "animate-spin" : ""} /> Sync</Button>
          </div>
          <p className="mt-3 text-[12.5px] text-muted">
            Everything lives in a <b>Kobo</b> folder in your Drive, and each device writes only its own file there — so two phones can't overwrite each other.
            {sync.at ? ` Last synced ${new Date(sync.at).toLocaleTimeString("en-NG")}.` : ""}
          </p>
          {sync.error && <div className="mt-2"><Note tone="danger"><AlertTriangle size={14} className="mt-px shrink-0" /><span>{sync.error}</span></Note></div>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {sync.folder && (
              <a href={folderUrl(sync.folder)} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[12.5px] text-accent underline">
                Open the folder <ExternalLink size={12} />
              </a>
            )}
            <span className="flex-1" />
            <Button
              size="sm" variant="ghost"
              onClick={async () => {
                if (await confirm({ title: "Disconnect Google?", body: "Your money stays on this device, and the Kobo folder stays in your Drive. Syncing stops until you sign in again.", ok: "Disconnect" })) {
                  signOut(true);
                  forgetSyncMeta();
                  toast("Google disconnected");
                }
              }}
            >
              Disconnect
            </Button>
          </div>
          <label className="mt-4 flex items-start gap-2 text-[13px]">
            <Toggle on={s.feedOn} onChange={v => { setSettings({ feedOn: v }); void syncNow(); }} label="Write a plan feed" />
            <span>
              <b>Write a plan feed for Cadence</b>
              <br />
              <span className="text-[12px] text-muted">
                Puts a small list of bills and loan repayments coming up in the Kobo folder, which Cadence's hub can read, so they show up in your planner. It never leaves your Drive.
              </span>
            </span>
          </label>
        </>
      ) : (
        <>
          <p className="mb-3 text-[13px] text-muted">
            Kobo works perfectly well on one device without this. Connect Google and your money also lives in a <b>Kobo</b> folder in your own Drive,
            so your phone and your laptop stay in step. Kobo asks for the <code className="text-[12px]">drive.file</code> permission only, which lets it see
            the files it made and nothing else in your Drive.
          </p>
          {g.error && <div className="mb-3"><Note tone="danger"><AlertTriangle size={14} className="mt-px shrink-0" /><span>{g.error}</span></Note></div>}
          {clientId() ? (
            <Button variant="primary" onClick={() => void connect({ prompt: "select_account" }).then(ok => { if (ok) void syncNow(); })} disabled={g.busy}>
              {g.busy ? <Loader2 size={15} className="animate-spin" /> : <Cloud size={15} />} Connect Google Drive
            </Button>
          ) : <SetUpSync />}
        </>
      )}

      <div className="mt-4 border-t border-border pt-3">
        {editing ? (
          <div className="flex flex-wrap items-center gap-2">
            <input value={id} onChange={e => setId(e.target.value)} aria-label="Google client ID" placeholder="…apps.googleusercontent.com" className="field h-10 min-w-0 flex-1 font-mono text-[12px]" />
            <Button
              size="sm" variant="primary"
              onClick={() => {
                const v = id.trim();
                if (v && !v.endsWith(".apps.googleusercontent.com")) {
                  toast("That doesn't look like a client ID", { sub: "Google's ends in .apps.googleusercontent.com — copy the Client ID, not the secret or the project name.", tone: "error" });
                  return;
                }
                setClientId(v);
                setEditing(false);
                if (!v) { toast("Client ID removed"); return; }
                // This click is the tap Google needs to allow its pop-up, so go straight there.
                void connect({ prompt: "select_account" }).then(ok => { if (ok) void syncNow(); });
              }}
            >
              Save and connect
            </Button>
            <Button size="sm" variant="ghost" onClick={() => { setId(clientId()); setEditing(false); }}>Cancel</Button>
          </div>
        ) : (
          clientId() ? (
            <button onClick={() => setEditing(true)} className="text-[12px] text-muted hover:text-fg">
              Change the Google client ID ({clientId().slice(0, 12)}…)
            </button>
          ) : (
            <Button size="sm" variant="primary" onClick={() => setEditing(true)}>Paste the client ID</Button>
          )
        )}
      </div>
    </Panel>
  );
}

/**
 * Google needs to know which app is asking before it will let anyone sign in, and that means
 * one free client ID of your own. The steps are short but easy to get wrong, so they are here
 * rather than in a file on GitHub, with the one value Google is fussy about — the web address
 * it must trust — ready to copy.
 */
function SetUpSync() {
  const origin = typeof location === "undefined" ? "" : location.origin;
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(origin); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { toast("Copy it by hand: " + origin, { tone: "error" }); }
  };
  const step = "grid size-5 shrink-0 place-items-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent-strong";
  return (
    <div className="rounded-xl border border-border bg-surface-2/40 p-4">
      <p className="mb-1 text-[13.5px] font-semibold">Sync needs a Google client ID</p>
      <p className="mb-3 text-[12.5px] text-muted">
        It is free, takes about five minutes, and it is what lets Kobo ask for permission to use <i>its own folder</i> in your Drive — nothing else.
        Do it once; every device you sign in on then stays in step.
      </p>
      <ol className="space-y-2.5 text-[12.5px]">
        <li className="flex gap-2">
          <span className={step}>1</span>
          <span><a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer" className="text-accent underline">Create a Google Cloud project</a> and call it Kobo.</span>
        </li>
        <li className="flex gap-2">
          <span className={step}>2</span>
          <span>Turn on the <a href="https://console.cloud.google.com/apis/library/drive.googleapis.com" target="_blank" rel="noreferrer" className="text-accent underline">Google Drive API</a> for it.</span>
        </li>
        <li className="flex gap-2">
          <span className={step}>3</span>
          <span>
            Under <b>Google Auth Platform → Branding</b>, name the app Kobo, give your email, and set the audience to <b>External</b>.
            Then under <b>Audience</b>, add your own Google account as a <b>test user</b> — without that, Google won't let you in.
          </span>
        </li>
        <li className="flex gap-2">
          <span className={step}>4</span>
          <span>
            Under <b>Data access</b>, add the scope <code className="rounded bg-surface px-1 text-[11.5px]">drive.file</code>. It is the narrow one: Kobo sees only the files it made itself.
          </span>
        </li>
        <li className="flex gap-2">
          <span className={step}>5</span>
          <div className="min-w-0">
            <span><a href="https://console.cloud.google.com/apis/credentials/oauthclient" target="_blank" rel="noreferrer" className="text-accent underline">Create an OAuth client</a> of type <b>Web application</b>. Under <b>Authorised JavaScript origins</b>, add exactly this:</span>
            <div className="mt-1.5 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-lg border border-border bg-surface px-2 py-1.5 font-mono text-[12px]">{origin}</code>
              <Button size="sm" variant={copied ? "primary" : "outline"} onClick={() => void copy()}>
                {copied ? <><Check size={13} /> Copied</> : "Copy"}
              </Button>
            </div>
            <p className="mt-1 text-[11.5px] text-faint">Leave the redirect URIs empty — Kobo uses Google's pop-up, which doesn't use them.</p>
          </div>
        </li>
        <li className="flex gap-2">
          <span className={step}>6</span>
          <span>Copy the <b>Client ID</b> it gives you and paste it below. It is public by design; there is no secret to keep.</span>
        </li>
      </ol>
      <p className="mt-3 text-[11.5px] text-faint">
        Already have a client ID from another app of yours on this same web address? It will work here as it is — but the two apps then share one identity, so each can see the files the other made in your Drive.
      </p>
    </div>
  );
}

function LockCard() {
  const s = useSettings();
  const confirm = useConfirm();
  const [setting, setSetting] = useState(false);
  const [canBio, setCanBio] = useState(false);
  useEffect(() => { void biometricAvailable().then(setCanBio); }, []);

  return (
    <Panel title="Lock">
      <p className="mb-3 text-[12.5px] text-muted">
        A PIN hides Kobo behind a passcode on this device and locks it again when you leave it idle. It's a lock on the screen, not encryption — see the <a href={`${import.meta.env.BASE_URL}privacy.html`} className="text-accent underline">privacy page</a>.
      </p>
      {hasPin() ? (
        <>
          <p className="mb-3 flex items-center gap-1.5 text-[13px] text-success"><Check size={14} /> A PIN is set on this device</p>
          <label className="mb-3 block text-[13px]">
            Lock when idle for
            <select value={s.lockAfterMinutes} onChange={e => setSettings({ lockAfterMinutes: Number(e.target.value) })} className="field mt-1 h-10 max-w-[12rem] text-[13px]">
              <option value={0}>never (only on opening)</option>
              <option value={1}>1 minute</option>
              <option value={5}>5 minutes</option>
              <option value={15}>15 minutes</option>
              <option value={60}>an hour</option>
            </select>
          </label>
          {canBio && (
            <label className="mb-3 flex items-center gap-2 text-[13px]">
              <Toggle
                on={biometricOn()}
                onChange={async v => {
                  if (v) { const ok = await enableBiometric(); toast(ok ? "Fingerprint unlock on" : "Your device didn't register it", ok ? {} : { tone: "error" }); }
                  else { disableBiometric(); toast("Fingerprint unlock off"); }
                }}
                label="Unlock with a fingerprint"
              />
              <Fingerprint size={14} className="text-muted" /> Unlock with your fingerprint or face
            </label>
          )}
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setSetting(true)}>Change the PIN</Button>
            <Button
              size="sm" variant="ghost" className="text-danger"
              onClick={async () => {
                if (await confirm({ title: "Turn the lock off?", body: "Kobo will open straight away on this device.", ok: "Turn it off", danger: true })) {
                  clearPin(); disableBiometric(); toast("Lock turned off");
                }
              }}
            >
              Turn it off
            </Button>
          </div>
        </>
      ) : (
        <Button variant="primary" onClick={() => setSetting(true)}><Lock size={15} /> Set a PIN</Button>
      )}
      <PinModal open={setting} onClose={() => setSetting(false)} />
    </Panel>
  );
}

function PinModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [offer, setOffer] = useState(false);
  const [canBio, setCanBio] = useState(false);
  useEffect(() => { void biometricAvailable().then(setCanBio); }, []);
  const short = a.length < 4;
  const mismatch = !!b && a !== b;

  // Straight after the PIN is set: the one moment the fingerprint offer makes sense.
  if (offer) {
    return (
      <Modal open={open} onClose={() => { setOffer(false); onClose(); }} title="Unlock with your fingerprint?">
        <p className="mb-4 text-[13px] text-muted">
          Your PIN is set. On this device you can open Kobo with your fingerprint or face instead of typing it —
          the PIN still works, and is still what Kobo checks underneath.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => { setOffer(false); onClose(); }}>Not now</Button>
          <Button
            variant="primary"
            onClick={async () => {
              const ok = await enableBiometric();
              toast(ok ? "Fingerprint unlock is on" : "Your device didn't register it", ok ? {} : { tone: "error" });
              setOffer(false);
              onClose();
            }}
          >
            <Fingerprint size={15} /> Use my fingerprint
          </Button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal open={open} onClose={onClose} title={hasPin() ? "Change the PIN" : "Set a PIN"}>
      <form
        onSubmit={async e => {
          e.preventDefault();
          if (short || mismatch) return;
          await setPin(a);
          toast("PIN set on this device");
          setA(""); setB("");
          // Offer the fingerprint here rather than hiding it in a toggle below.
          if (canBio && !biometricOn()) { setOffer(true); return; }
          onClose();
        }}
        className="space-y-3"
      >
        <p className="text-[13px] text-muted">Four digits or more. It isn't stored anywhere and can't be recovered, so pick one you'll remember.</p>
        <input autoFocus type="password" inputMode="numeric" value={a} onChange={e => setA(e.target.value.replace(/\D/g, "").slice(0, 8))}
          placeholder="New PIN" aria-label="New PIN" className="field h-11 tabular tracking-[0.3em]" />
        <input type="password" inputMode="numeric" value={b} onChange={e => setB(e.target.value.replace(/\D/g, "").slice(0, 8))}
          placeholder="Again" aria-label="Repeat the PIN" className="field h-11 tabular tracking-[0.3em]" />
        {mismatch && <p className="text-[12px] text-danger">Those two don't match.</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={short || mismatch}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}

function RemindersCard() {
  const s = useSettings();
  const [permission, setPermission] = useState(canNotify() ? Notification.permission : "denied");
  return (
    <Panel title="Reminders">
      <label className="flex items-start gap-2 text-[13px]">
        <Toggle on={s.notifyOn} onChange={v => setSettings({ notifyOn: v })} label="Remind me about bills and repayments" />
        <span>
          <b>Bills and repayments coming up</b>
          <br />
          <span className="text-[12px] text-muted">
            Kobo can only remind you while it's open, or installed and running in the background — it has no server to push from. For alerts that reach a closed phone,
            turn on the plan feed above and let Cadence do the nudging.
          </span>
        </span>
      </label>
      {s.notifyOn && canNotify() && permission !== "granted" && (
        <div className="mt-3">
          <Button size="sm" onClick={() => void askPermission().then(p => { setPermission(p); toast(p === "granted" ? "Notifications allowed" : "Notifications not allowed"); })}>
            <Bell size={14} /> Allow notifications on this device
          </Button>
        </div>
      )}
    </Panel>
  );
}

function AiCard() {
  const s = useSettings();
  const [key, setKey] = useState(s.geminiKey);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const k = key.trim();
    if (!k) { setSettings({ geminiKey: "" }); toast("Key removed"); return; }
    setBusy(true);
    try {
      const check = await checkKey(k);
      if (!check.ok) { toast(KEY_PROBLEM[check.reason], { tone: "error" }); return; }
      setSettings({ geminiKey: k });
      toast("Gemini key saved", { sub: "Receipts and loose sentences can be read now." });
    } catch (e) {
      toast(aiMessage(e), { tone: "error" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title="AI (optional)">
      <p className="mb-3 text-[12.5px] text-muted">
        Your own Gemini key, for reading receipt photos, making sense of a typed line Kobo can't place, and writing up a month.
        Calls go from this device straight to Google; there's no server in between. The key is kept here and in your Drive folder.
        {" "}<a href={AI_STUDIO_URL} target="_blank" rel="noreferrer" className="text-accent underline">Get a free key</a>.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input value={key} onChange={e => setKey(e.target.value)} type="password" aria-label="Gemini key" placeholder="Paste your key" className="field h-10 min-w-0 flex-1 font-mono text-[12px]" />
        <Button size="sm" variant="primary" onClick={() => void save()} disabled={busy}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} Save
        </Button>
      </div>
      {s.geminiKey && (
        <label className="mt-3 block text-[13px]">
          Model
          <select value={s.geminiModel} onChange={e => setSettings({ geminiModel: e.target.value })} className="field mt-1 h-10 max-w-xs text-[13px]">
            {MODELS.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
      )}
    </Panel>
  );
}

function LifeOsCard() {
  const s = useSettings();
  const [key, setKey] = useState(s.lifeosToken ?? "");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setKey(s.lifeosToken ?? ""); }, [s.lifeosToken]);

  const save = async () => {
    setBusy(true);
    setSettings({ lifeosToken: key.trim() });
    if (key.trim()) {
      const out = await talkToLifeOs().catch(() => null);
      toast(out?.said ? "Life OS has heard from Kobo" : "Saved, but Life OS did not answer");
    } else {
      toast("Life OS disconnected");
    }
    setBusy(false);
  };

  return (
    <Panel title="Life OS (optional)">
      <p className="mb-3 text-[12.5px] text-muted">
        Life OS keeps the rest of your life \u2014 deadlines, applications, mail. With a token from
        its <b>Your apps</b> page, Kobo tells it what is owed and when, and picks up anything you
        asked it for there: marking a bill paid, adding an entry from a receipt. Kobo does the work
        itself, with its own rules, and never changes a recorded amount from outside.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input value={key} onChange={e => setKey(e.target.value)} type="password" aria-label="Life OS token"
          placeholder="Paste the token" className="field h-10 min-w-0 flex-1 font-mono text-[12px]" />
        <Button size="sm" variant="primary" onClick={() => void save()} disabled={busy}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Share2 size={14} />} Save
        </Button>
      </div>
    </Panel>
  );
}

function DataCard() {
  const confirm = useConfirm();
  return (
    <Panel title="Your data">
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => { const b = downloadBackup(); toast("Backup saved", { sub: `${b.transactions.length} entries, ${b.loans.length} loans` }); }}>
          <Download size={15} /> Save a backup
        </Button>
        <Link to="/import" className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-surface px-4 text-sm font-medium hover:bg-surface-2">
          <Upload size={15} /> Import
        </Link>
      </div>
      <p className="mt-3 text-[12px] text-muted">
        The backup is plain JSON, in the same shape Selah's export uses — either app can read either file, and so can you.
      </p>
      <div className="mt-4 border-t border-border pt-3">
        <Button
          variant="ghost" className="text-danger"
          onClick={async () => {
            const ok = await confirm({
              title: "Clear Kobo from this device?",
              body: "Everything stored here goes. If you're connected to Google, it all comes back from your Drive when you sign in again — if you're not, it's gone for good. Save a backup first.",
              ok: "Clear this device", danger: true,
            });
            if (!ok) return;
            await idb.clear().catch(() => {});
            forgetSyncMeta();
            try { localStorage.clear(); sessionStorage.clear(); } catch {}
            location.reload();
          }}
        >
          <Trash2 size={15} /> Clear this device
        </Button>
      </div>
    </Panel>
  );
}

function AboutCard() {
  return (
    <Panel title="About">
      <p className="text-[12.5px] text-muted">
        Kobo keeps your money on your own device and in your own Drive. No server, no database, no account, no analytics — it's plain files served by GitHub Pages.
      </p>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
        <a href={`${import.meta.env.BASE_URL}privacy.html`} className="text-accent underline">Privacy</a>
        <a href={`${import.meta.env.BASE_URL}terms.html`} className="text-accent underline">Terms</a>
        <a href="https://github.com/peteradepoju/kobo" target="_blank" rel="noreferrer" className="text-accent underline">Source</a>
        <a href="https://peteradepoju.github.io/cadence/" target="_blank" rel="noreferrer" className="text-accent underline">Cadence, the planner</a>
      </div>
    </Panel>
  );
}
