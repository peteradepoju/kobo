// The plan: deciding what the money is for, before it arrives.
//
// Budgets on their own are a set of unrelated ceilings — nothing in them knows what you earn,
// so nothing can tell you the set doesn't add up. A plan starts from income and insists on the
// arithmetic: every naira is promised to something, or it is sitting unassigned, or you have
// promised more than you have. Those are the only three answers, and a plan says which.
//
// Two kinds of promise. A rule is a share of income — a tithe, savings, a buffer — which moves
// when income moves. A category plan is an amount, optionally under a ceiling expressed as a
// share of income, so the ceiling moves even though the amount doesn't.

import { monthlyCost } from "./bill-math";
import { convert, type Rates } from "./money";
import type { Bill, Budget, Rule } from "./model";

export interface PlanLine {
  key: string;
  label: string;
  /** Monthly, in the main currency. */
  planned: number;
  /** The most this may be, from its ceiling share of income. Null when no ceiling is set. */
  ceiling: number | null;
  overCeiling: boolean;
  /** Bills already committed under this category, monthly. */
  committed: number;
  /** Bills alone exceed what the category is planned to spend: the plan is not honest yet. */
  overCommitted: boolean;
  /** Share of monthly income. */
  share: number;
}

export type Verdict = "no-income" | "balanced" | "unassigned" | "over";

export interface Plan {
  income: number;
  rules: (PlanLine & { kind: Rule["kind"] })[];
  categories: PlanLine[];
  /** Rules that set money aside rather than spend it. */
  savings: number;
  /** Everything promised: rules plus category plans, with no double counting. */
  planned: number;
  leftToAssign: number;
  shareUsed: number;
  verdict: Verdict;
  overCeiling: PlanLine[];
  overCommitted: PlanLine[];
  /**
   * The savings share that would make it balance, when there is a savings rule to move.
   * Null when there is none, or when no share of it could close the gap.
   */
  balancingSavings: number | null;
}

const n = (v: unknown) => Number(v) || 0;
const round = (v: number) => Math.round(v * 100) / 100;

export interface PlanInput {
  /** Monthly income in the main currency. */
  income: number;
  rules: Rule[];
  budgets: Budget[];
  bills: Bill[];
  base: string;
  rates: Rates;
}

/** What each category has already committed through its bills, per month. */
export function committedByCategory(bills: Bill[], base: string, rates: Rates): Map<string, number> {
  const m = new Map<string, number>();
  for (const b of bills) {
    if (b.archived) continue;
    const monthly = convert(monthlyCost(b), b.currency, base, rates) ?? 0;
    if (!monthly) continue;
    m.set(b.category, (m.get(b.category) ?? 0) + monthly);
  }
  return m;
}

export function buildPlan({ income, rules, budgets, bills, base, rates }: PlanInput): Plan {
  const committed = committedByCategory(bills, base, rates);
  const share = (v: number) => (income > 0 ? v / income : 0);

  const ruleLines = rules.map(r => {
    const planned = round(n(r.percent) * income);
    return {
      key: r.id,
      label: r.name,
      kind: r.kind,
      planned,
      ceiling: null,
      overCeiling: false,
      committed: 0,
      overCommitted: false,
      share: share(planned),
    };
  });

  // A spending rule lands in a category, and that category's own plan is taken to include it:
  // a tithe of 10% and a "Giving" budget of the same money are one promise, not two.
  const coveredByRule = new Map<string, number>();
  for (const r of rules) {
    if (r.kind !== "spend" || !r.category) continue;
    coveredByRule.set(r.category, (coveredByRule.get(r.category) ?? 0) + round(n(r.percent) * income));
  }

  const names = [...new Set([...budgets.map(b => b.category), ...committed.keys()])].sort();
  const categories: PlanLine[] = names.map(name => {
    const budget = budgets.find(b => b.category === name);
    const bills = committed.get(name) ?? 0;
    // Planned is what you said, when you said it; otherwise it is what the bills already commit,
    // because a bill you have not budgeted for is still money leaving.
    const planned = budget ? n(budget.amount) : bills;
    const ceilingShare = budget?.ceiling ?? null;
    const ceiling = ceilingShare != null && income > 0 ? round(ceilingShare * income) : null;
    return {
      key: name,
      label: name,
      planned,
      ceiling,
      overCeiling: ceiling != null && planned > ceiling + 0.005,
      committed: bills,
      overCommitted: !!budget && bills > n(budget.amount) + 0.005,
      share: share(planned),
    };
  });

  // Category plans already carry whatever a spending rule put there, so only the part of a
  // rule that its category does not cover is added on top. Otherwise the tithe is counted twice.
  const categoryTotal = categories.reduce((a, c) => a + c.planned, 0);
  let ruleExtra = 0;
  for (const r of rules) {
    const amount = round(n(r.percent) * income);
    if (r.kind === "savings" || !r.category) { ruleExtra += amount; continue; }
    const cat = categories.find(c => c.key === r.category);
    if (!cat) { ruleExtra += amount; continue; }
    const covered = Math.min(amount, Math.max(0, cat.planned));
    ruleExtra += amount - covered;
  }

  const planned = round(categoryTotal + ruleExtra);
  const savings = round(ruleLines.filter(r => r.kind === "savings").reduce((a, r) => a + r.planned, 0));
  const leftToAssign = round(income - planned);

  const verdict: Verdict = income <= 0 ? "no-income"
    : Math.abs(leftToAssign) < 1 ? "balanced"
    : leftToAssign > 0 ? "unassigned" : "over";

  // If savings is the lever, what share would close the gap? Everything else held still.
  const savingsPercent = rules.filter(r => r.kind === "savings").reduce((a, r) => a + n(r.percent), 0);
  const savingsAmount = round(savingsPercent * income);
  const balancing = income > 0 && savingsPercent > 0
    ? (savingsAmount + leftToAssign) / income
    : null;

  return {
    income,
    rules: ruleLines,
    categories,
    savings,
    planned,
    leftToAssign,
    shareUsed: share(planned),
    verdict,
    overCeiling: categories.filter(c => c.overCeiling),
    overCommitted: categories.filter(c => c.overCommitted),
    balancingSavings: balancing != null && balancing >= 0 ? round(balancing * 10000) / 10000 : null,
  };
}
