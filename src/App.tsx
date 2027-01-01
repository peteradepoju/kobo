import { useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from "react-router";
import { Shell } from "./components/shell";
import { ConfirmProvider, Toaster, toast } from "./components/ui";
import { LockScreen } from "./components/lock-screen";
import { Palette } from "./components/palette";
import { TxSheet } from "./components/tx-sheet";
import { OverviewPage } from "./pages/overview";
import { TransactionsPage } from "./pages/transactions";
import { BudgetsPage } from "./pages/budgets";
import { SavingsPage } from "./pages/savings";
import { LoansPage } from "./pages/loans";
import { BillsPage } from "./pages/bills";
import { ReportsPage } from "./pages/reports";
import { ForecastPage } from "./pages/forecast";
import { PlanPage } from "./pages/plan";
import { SplitPage } from "./pages/split";
import { SettingsPage } from "./pages/settings";
import { ImportPage } from "./pages/import";
import { CapturePage } from "./pages/capture";
import { useLocked } from "./lib/lock";
import { setToaster } from "./lib/notify";
import { setCategoryRenames, setCustomEmoji } from "./lib/money";
import { useSettings } from "./lib/store";
import { openPalette, openTx } from "./lib/ui-state";

function Keys() {
  const nav = useNavigate();
  useEffect(() => {
    let g = 0;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable=true]")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector("[role=dialog]")) return;
      const k = e.key.toLowerCase();
      // "g" then a letter goes somewhere, the way Cadence does it.
      if (Date.now() - g < 1200) {
        g = 0;
        const to = { o: "/", e: "/transactions", b: "/bills", l: "/loans", s: "/savings", u: "/budgets", r: "/reports", f: "/forecast", p: "/plan", x: "/split", c: "/settings" }[k];
        if (to) { e.preventDefault(); nav(to); }
        return;
      }
      if (k === "g") { g = Date.now(); return; }
      if (k === "n" || k === "a") { e.preventDefault(); openTx({ kind: "expense" }); }
      else if (k === "i") { e.preventDefault(); openTx({ kind: "income" }); }
      else if (k === "/") { e.preventDefault(); openPalette(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nav]);
  return null;
}

function Wiring() {
  const nav = useNavigate();
  const s = useSettings();
  // Category icons and renames live in settings; money.ts needs them to draw a picker.
  setCustomEmoji(s.categoryEmoji);
  setCategoryRenames(s.categoryRenames);
  useEffect(() => {
    setToaster((title, body, url) => toast(title, { sub: body, action: url ? { label: "Open", run: () => nav(url) } : undefined, ms: 8000 }));
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === "open" && typeof e.data.url === "string") nav(e.data.url.replace(import.meta.env.BASE_URL, "/"));
    };
    navigator.serviceWorker?.addEventListener("message", onMsg);
    return () => navigator.serviceWorker?.removeEventListener("message", onMsg);
  }, [nav]);
  return null;
}

export default function App() {
  const locked = useLocked();
  if (locked) return <LockScreen />;
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "")}>
      <ConfirmProvider>
        <Keys />
        <Wiring />
        <Shell>
          <Routes>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/transactions" element={<TransactionsPage />} />
            <Route path="/bills" element={<BillsPage />} />
            <Route path="/loans" element={<LoansPage />} />
            <Route path="/savings" element={<SavingsPage />} />
            <Route path="/budgets" element={<BudgetsPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/forecast" element={<ForecastPage />} />
            <Route path="/plan" element={<PlanPage />} />
            <Route path="/split" element={<SplitPage />} />
            <Route path="/import" element={<ImportPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/add" element={<CapturePage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Shell>
        <TxSheet />
        <Palette />
        <Toaster />
      </ConfirmProvider>
    </BrowserRouter>
  );
}
