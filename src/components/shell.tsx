import { useEffect, useState, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router";
import {
  AlertCircle, ArrowDownCircle, ArrowUpCircle, CalendarClock, Cloud, CloudOff, HandCoins, LayoutGrid, Lock, Menu,
  PiggyBank, Plus, Receipt, RefreshCw, Repeat, Scale, Search, Settings, Wallet,
} from "lucide-react";
import { Modal, cx, IconBtn } from "./ui";
import { connect, useGoogle } from "../lib/google";
import { syncNow, useSync } from "../lib/sync";
import { hasPin, lockNow } from "../lib/lock";
import { openPalette, openTx } from "../lib/ui-state";
import { useColl, useSettings } from "../lib/store";
import { buzz } from "../lib/haptics";
import { missed } from "../lib/bill-math";
import { owing } from "../lib/compute";
import { today as todayFn } from "../lib/dates";

const NAV = [
  { to: "/", label: "Overview", icon: LayoutGrid, end: true },
  { to: "/transactions", label: "Entries", icon: Receipt },
  { to: "/bills", label: "Bills", icon: Repeat },
  { to: "/loans", label: "Loans & owing", icon: HandCoins },
  { to: "/savings", label: "Savings", icon: PiggyBank },
  { to: "/budgets", label: "Budgets", icon: Wallet },
  { to: "/plan", label: "Plan", icon: Scale },
  { to: "/forecast", label: "Months ahead", icon: CalendarClock },
  { to: "/reports", label: "Reports", icon: ArrowUpCircle },
];

function useBadges() {
  const bills = useColl("bills");
  const loans = useColl("loans");
  const payments = useColl("payments");
  const s = useSettings();
  const today = todayFn();
  const billsDue = bills.filter(b => !b.archived && missed(b, today).length).length;
  const o = owing(loans, payments, s.base, s.rates, today);
  return { billsDue, loansOverdue: o.overdue ? o.count : 0 };
}

export function SyncBadge({ compact }: { compact?: boolean }) {
  const s = useSync();
  const g = useGoogle();
  const nav = useNavigate();
  if (!g.account) {
    return compact ? null : (
      <button onClick={() => nav("/settings")} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-muted hover:bg-surface-2 hover:text-fg">
        <CloudOff size={14} /> Not syncing — set it up
      </button>
    );
  }
  const map = {
    off: { icon: <CloudOff size={14} />, text: "Sync off" },
    syncing: { icon: <RefreshCw size={14} className="animate-spin" />, text: `Syncing${s.detail ? " " + s.detail : ""}…` },
    synced: { icon: <Cloud size={14} />, text: "Synced" },
    paused: { icon: <AlertCircle size={14} className="text-warning" />, text: "Tap to resume sync" },
    offline: { icon: <CloudOff size={14} />, text: "Offline · saved here" },
    error: { icon: <AlertCircle size={14} className="text-danger" />, text: "Sync problem" },
  }[s.status];
  return (
    <button
      title={s.error ?? undefined}
      onClick={() => {
        if (s.status === "paused") void connect().then(ok => { if (ok) void syncNow(); });
        else if (s.status === "error") nav("/settings");
        else void syncNow();
      }}
      className={cx("flex items-center gap-2 rounded-lg text-xs text-muted hover:bg-surface-2 hover:text-fg", compact ? "p-2" : "w-full px-2 py-1.5")}
    >
      {map.icon}{!compact && <span className="truncate">{map.text}</span>}
    </button>
  );
}

function AddButtons({ onDone }: { onDone?: () => void }) {
  const go = (kind: "expense" | "income") => () => { openTx({ kind }); onDone?.(); };
  return (
    <div className="grid grid-cols-2 gap-2">
      <button onClick={go("expense")} className="flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-accent px-2 text-[13.5px] font-medium text-on-accent hover:opacity-90">
        <ArrowUpCircle size={17} /> Money out
      </button>
      <button onClick={go("income")} className="flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-surface px-2 text-[13.5px] font-medium hover:bg-surface-2">
        <ArrowDownCircle size={17} className="text-success" /> Money in
      </button>
    </div>
  );
}

function Sidebar() {
  const badges = useBadges();
  const link = (active: boolean) =>
    cx("flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-[14px] transition-colors",
      active ? "bg-surface-2 font-medium text-fg" : "text-muted hover:bg-surface-2/70 hover:text-fg");
  return (
    <nav className="sticky top-0 hidden h-screen w-[248px] flex-none flex-col overflow-y-auto border-r border-border bg-bg px-3 py-4 no-scrollbar md:flex">
      <div className="mb-4 flex items-center justify-between px-2">
        <NavLink to="/" className="font-display text-[28px] leading-none tracking-tight">Kobo</NavLink>
        <IconBtn label="Search (⌘K)" onClick={openPalette}><Search size={17} /></IconBtn>
      </div>
      <div className="mb-3"><AddButtons /></div>
      <div className="space-y-0.5">
        {NAV.map(n => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => link(isActive)}>
            <n.icon size={17} strokeWidth={1.8} />
            <span className="flex-1">{n.label}</span>
            {n.to === "/bills" && badges.billsDue > 0 && <span className="tabular text-xs text-danger">{badges.billsDue}</span>}
            {n.to === "/loans" && badges.loansOverdue > 0 && <span className="tabular text-xs text-danger">{badges.loansOverdue}</span>}
          </NavLink>
        ))}
      </div>
      <div className="flex-1" />
      <div className="mt-4 space-y-0.5 border-t border-border pt-3">
        <NavLink to="/settings" className={({ isActive }) => link(isActive)}><Settings size={17} strokeWidth={1.8} /> Settings</NavLink>
        {hasPin() && (
          <button onClick={lockNow} className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-[14px] text-muted hover:bg-surface-2 hover:text-fg">
            <Lock size={17} strokeWidth={1.8} /> Lock now
          </button>
        )}
        <SyncBadge />
      </div>
    </nav>
  );
}

function MobileNav() {
  const badges = useBadges();
  const [more, setMore] = useState(false);
  const nav = useNavigate();
  const loc = useLocation();
  useEffect(() => setMore(false), [loc.pathname]);
  const tab = (to: string, label: string, Icon: typeof Wallet, end = false, badge = 0) => (
    <NavLink key={to} to={to} end={end} onClick={() => buzz("tap")} className={({ isActive }) => cx("flex flex-1 flex-col items-center gap-0.5 pb-1.5 pt-2.5 text-[11px]", isActive ? "text-fg" : "text-muted")}>
      <span className="relative">
        <Icon size={21} strokeWidth={1.8} />
        {!!badge && <span className="absolute -right-2 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] tabular text-white">{badge}</span>}
      </span>
      {label}
    </NavLink>
  );
  return (
    <>
      {/* The home screen has Money out and Money in across the card, so a floating + there
          would only cover what you came to read. Everywhere else it is the quickest way in. */}
      {loc.pathname !== "/" && (
        <button
          aria-label="Add money out" onClick={() => { buzz("tap"); openTx({ kind: "expense" }); }}
          className="fixed bottom-[76px] right-4 z-30 grid size-14 place-items-center rounded-full bg-accent text-on-accent shadow-float md:hidden"
          style={{ marginBottom: "env(safe-area-inset-bottom)" }}
        >
          <Plus size={26} />
        </button>
      )}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-border bg-bg/95 backdrop-blur safe-bottom md:hidden">
        {tab("/", "Overview", LayoutGrid, true)}
        {tab("/transactions", "Entries", Receipt)}
        {tab("/bills", "Bills", Repeat, false, badges.billsDue)}
        {tab("/loans", "Owing", HandCoins, false, badges.loansOverdue)}
        <button onClick={() => { buzz("tap"); setMore(true); }} className="flex flex-1 flex-col items-center gap-0.5 pb-1.5 pt-2.5 text-[11px] text-muted">
          <Menu size={21} strokeWidth={1.8} />More
        </button>
      </nav>
      <Modal open={more} onClose={() => setMore(false)} title="Kobo">
        <div className="mb-4"><AddButtons onDone={() => setMore(false)} /></div>
        <div className="mb-4 grid grid-cols-3 gap-2">
          {[...NAV.filter(n => !["/", "/transactions", "/bills", "/loans"].includes(n.to)),
            { to: "/settings", label: "Settings", icon: Settings, end: false }].map(n => (
            <button key={n.to} onClick={() => nav(n.to)} className="flex flex-col items-center gap-1.5 rounded-2xl bg-surface-2 py-3 text-sm">
              <n.icon size={20} strokeWidth={1.8} />{n.label}
            </button>
          ))}
          <button onClick={() => { setMore(false); openPalette(); }} className="flex flex-col items-center gap-1.5 rounded-2xl bg-surface-2 py-3 text-sm">
            <Search size={20} strokeWidth={1.8} />Search
          </button>
          {hasPin() && (
            <button onClick={() => { setMore(false); lockNow(); }} className="flex flex-col items-center gap-1.5 rounded-2xl bg-surface-2 py-3 text-sm">
              <Lock size={20} strokeWidth={1.8} />Lock
            </button>
          )}
        </div>
        <SyncBadge />
      </Modal>
    </>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <main className="min-w-0 flex-1 pb-28 md:pb-10">
        <div className="flex items-center justify-between px-4 pt-3 safe-top md:hidden">
          <span className="font-display text-2xl">Kobo</span>
          <div className="flex items-center"><SyncBadge compact /><IconBtn label="Search" onClick={openPalette}><Search size={19} /></IconBtn></div>
        </div>
        {children}
      </main>
      <MobileNav />
    </div>
  );
}

export function Page({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return <div className={cx("mx-auto pt-4 md:pt-9", wide ? "max-w-[1200px] px-4 md:px-6" : "max-w-[860px] px-4 md:px-8")}>{children}</div>;
}
