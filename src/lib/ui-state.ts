import { useSyncExternalStore } from "react";
import type { Transaction } from "./model";

// Small app-wide UI state: the amount sheet (money in / money out) and the search palette.

export type TxDraft = Partial<Transaction>;
interface UI { tx: { draft: TxDraft; editing: string | null } | null; palette: boolean }
let ui: UI = { tx: null, palette: false };
const subs = new Set<() => void>();
const set = (p: Partial<UI>) => { ui = { ...ui, ...p }; subs.forEach(f => f()); };

export const useUI = () => useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb); }, () => ui);
export const openTx = (draft: TxDraft = {}) => set({ tx: { draft, editing: null } });
export const editTx = (id: string) => set({ tx: { draft: {}, editing: id } });
export const closeTx = () => set({ tx: null });
export const openPalette = () => set({ palette: true });
export const closePalette = () => set({ palette: false });
