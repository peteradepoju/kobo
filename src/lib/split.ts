// Money that wasn't planned for: a gift, a side job, a bonus, a refund.
//
// Unplanned income is where a budget quietly fails. It arrives outside every category, feels
// like a windfall, and is gone before anything was decided — so the tithe doesn't get paid, the
// savings share is skipped, and if it was taxable the tax is a shock months later. The plan
// already says what shares the money answers to. This applies those same shares the moment it
// lands, and says plainly what is left to actually enjoy.

import type { Rule } from "./model";

/** Where the money came from, which decides whether tax has to come off it first. */
export type ExtraKind = "gift" | "side" | "bonus" | "refund";

export const EXTRA_KINDS: { value: ExtraKind; label: string; taxable: boolean; hint: string }[] = [
  { value: "gift", label: "A gift", taxable: false, hint: "Someone gave it to you" },
  { value: "side", label: "Side work", taxable: true, hint: "You earned it outside your salary" },
  { value: "bonus", label: "A bonus", taxable: true, hint: "Extra from work" },
  { value: "refund", label: "A refund", taxable: false, hint: "Money of yours coming back" },
];

export interface SplitLine {
  id: string;
  name: string;
  percent: number;
  amount: number;
  kind: Rule["kind"];
  category: string | null;
}

export interface Split {
  amount: number;
  kind: ExtraKind;
  /** True when nothing was split because it is small enough not to bother. */
  small: boolean;
  taxable: boolean;
  tax: number;
  lines: SplitLine[];
  /** Everything promised out of it: tax plus every rule. */
  promised: number;
  /** What is left, once it has all been taken off. */
  keep: number;
  /**
   * True when the rules together promise more than arrived. The split still reports each share
   * honestly rather than silently scaling them down — an impossible plan is worth seeing.
   */
  overPromised: boolean;
}

export interface SplitInput {
  amount: number;
  kind: ExtraKind;
  rules: Rule[];
  /** Share of taxable extra income to hold back, 0–1. */
  taxShare?: number;
  /** A gift at or under this is simply yours — no split, no ceremony. */
  smallGift?: number;
  /** Override which rules apply; by default every rule does, as it would to a salary. */
  only?: string[];
}

const round = (v: number) => Math.round(v * 100) / 100;

/**
 * Work out what an unplanned sum owes. Rule shares are taken off the whole amount, not what is
 * left after tax, because that is how a tithe on income is normally reckoned — the tax is still
 * income, it just isn't yours to keep.
 */
export function splitExtra({ amount, kind, rules, taxShare = 0, smallGift = 0, only }: SplitInput): Split {
  const taxable = EXTRA_KINDS.find(k => k.value === kind)?.taxable ?? false;
  const small = !taxable && smallGift > 0 && amount > 0 && amount <= smallGift;

  if (amount <= 0 || small) {
    return { amount, kind, small, taxable, tax: 0, lines: [], promised: 0, keep: Math.max(0, amount), overPromised: false };
  }

  const tax = taxable ? round(Math.max(0, Math.min(1, taxShare)) * amount) : 0;
  const lines = rules
    .filter(r => !only || only.includes(r.id))
    .map(r => ({
      id: r.id,
      name: r.name,
      percent: r.percent,
      amount: round(r.percent * amount),
      kind: r.kind,
      category: r.category,
    }))
    .filter(l => l.amount > 0);

  const promised = round(tax + lines.reduce((a, l) => a + l.amount, 0));
  return {
    amount,
    kind,
    small: false,
    taxable,
    tax,
    lines,
    promised,
    keep: round(amount - promised),
    overPromised: promised > amount + 0.005,
  };
}
