import { beforeEach, describe, expect, it } from "vitest";
import { _reset, all, get, settings } from "./store";
import {
  addCategory, addLoan, addTransaction, categoryList, deleteLoan, deletePayment, deleteTransaction,
  addBill, payBill, payLoan, removeCategory, renameCategory, restoreCategory, setBudget, unpayBill,
} from "./actions";

beforeEach(() => _reset());

describe("recording money", () => {
  it("fills in the sensible blanks", () => {
    const t = addTransaction({ kind: "expense", amount: 2500 });
    expect(t).toMatchObject({ currency: "NGN", category: "Other", method: "transfer" });
    expect(t.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it("never puts a payment method on money in", () => {
    expect(addTransaction({ kind: "income", amount: 100, method: "cash" }).method).toBe(null);
  });
});

describe("paying a loan", () => {
  const borrow = () => addLoan({ direction: "borrowed", counterparty: "FairMoney", principal: 100_000, frequency: "monthly", installments: 2, firstDue: "2026-04-01" });

  it("records the repayment and the expense together", () => {
    const loan = borrow();
    const p = payLoan(loan, 50_000, { day: "2026-04-01" });
    const tx = get("transactions", p.txId!)!;
    expect(tx).toMatchObject({ kind: "expense", amount: 50_000, category: "Loan repayment", loanId: loan.id, day: "2026-04-01" });
    expect(tx.note).toContain("FairMoney");
  });
  it("records money coming back in when you were the one who lent", () => {
    const loan = addLoan({ direction: "lent", counterparty: "Chidi", principal: 40_000 });
    const p = payLoan(loan, 40_000);
    expect(get("transactions", p.txId!)).toMatchObject({ kind: "income", category: "Loan repaid to me", method: null });
  });
  it("uses the category you chose for something that isn't a loan", () => {
    const owed = addLoan({ kind: "owe", direction: "borrowed", counterparty: "Tailor", principal: 25_000, category: "Clothing & personal care", note: "Agbada" });
    const p = payLoan(owed, 10_000);
    const tx = get("transactions", p.txId!)!;
    expect(tx.category).toBe("Clothing & personal care");
    expect(tx.note).toContain("Agbada");
  });
  it("can record a payment without touching the budget", () => {
    const p = payLoan(borrow(), 50_000, { toBudget: false });
    expect(p.txId).toBe(null);
    expect(all("transactions")).toHaveLength(0);
  });
  it("takes the expense away again when the payment is deleted", () => {
    const p = payLoan(borrow(), 50_000);
    deletePayment(p);
    expect(all("payments")).toHaveLength(0);
    expect(all("transactions")).toHaveLength(0);
  });
  it("keeps the budget entries when the loan itself is deleted, but unhooks them", () => {
    const loan = borrow();
    payLoan(loan, 50_000);
    deleteLoan(loan.id);
    expect(all("loans")).toHaveLength(0);
    expect(all("payments")).toHaveLength(0);
    expect(all("transactions")).toHaveLength(1);
    expect(all("transactions")[0].loanId).toBe(null);
  });
  it("leaves the payment standing if you delete only its budget entry", () => {
    const p = payLoan(borrow(), 50_000);
    deleteTransaction(p.txId!);
    expect(all("payments")).toHaveLength(1);
    expect(all("payments")[0].txId).toBe(null);
  });
});

describe("paying a bill", () => {
  const rent = () => addBill({ name: "Rent", amount: 500_000, every: "month", start: "2026-03-01", category: "Rent & housing" });

  it("marks the date paid and records the expense", () => {
    const bill = rent();
    const tx = payBill(bill, "2026-03-01")!;
    expect(tx).toMatchObject({ kind: "expense", amount: 500_000, category: "Rent & housing", billId: bill.id, day: "2026-03-01" });
    expect(get("bills", bill.id)!.paid).toEqual([{ due: "2026-03-01", txId: tx.id }]);
  });
  it("won't pay the same date twice", () => {
    const bill = rent();
    payBill(bill, "2026-03-01");
    expect(payBill(get("bills", bill.id)!, "2026-03-01")).toBe(null);
    expect(all("transactions")).toHaveLength(1);
  });
  it("takes a different amount when the bill went up this month", () => {
    const tx = payBill(rent(), "2026-03-01", { amount: 550_000 })!;
    expect(tx.amount).toBe(550_000);
  });
  it("undoes a payment, expense and all", () => {
    const bill = rent();
    payBill(bill, "2026-03-01");
    unpayBill(get("bills", bill.id)!, "2026-03-01");
    expect(get("bills", bill.id)!.paid).toEqual([]);
    expect(all("transactions")).toHaveLength(0);
  });
});

describe("budgets", () => {
  it("sets, changes and clears a category's limit", () => {
    setBudget("Transport", 30_000);
    expect(all("budgets")).toMatchObject([{ category: "Transport", amount: 30_000 }]);
    setBudget("Transport", 40_000);
    expect(all("budgets")).toHaveLength(1);
    expect(all("budgets")[0].amount).toBe(40_000);
    setBudget("Transport", null);
    expect(all("budgets")).toHaveLength(0);
  });
});

describe("your own categories", () => {
  it("adds one and shows it in the picker", () => {
    addCategory("expense", "Tailoring", "🧵");
    expect(categoryList("expense")).toContain("Tailoring");
    expect(settings().categoryEmoji.Tailoring).toBe("🧵");
  });
  it("hides a built-in one instead of deleting it, and brings it back", () => {
    removeCategory("expense", "Travel");
    expect(categoryList("expense")).not.toContain("Travel");
    restoreCategory("Travel");
    expect(categoryList("expense")).toContain("Travel");
  });
  it("deletes one of your own outright", () => {
    addCategory("expense", "Tailoring");
    removeCategory("expense", "Tailoring");
    expect(categoryList("expense")).not.toContain("Tailoring");
    expect(settings().ownExpense).toEqual([]);
  });
  it("won't let you remove the catch-all", () => {
    removeCategory("expense", "Other");
    expect(categoryList("expense")).toContain("Other");
  });
  it("doesn't add the same category twice, whatever the case", () => {
    addCategory("expense", "Tailoring");
    addCategory("expense", "tailoring");
    expect(settings().ownExpense).toEqual(["Tailoring"]);
  });
  it("treats adding back a hidden built-in as unhiding it", () => {
    removeCategory("expense", "Travel");
    addCategory("expense", "travel");
    expect(categoryList("expense")).toContain("Travel");
    expect(settings().ownExpense).toEqual([]);
  });
});

describe("renaming a category", () => {
  it("renames a built-in and moves the entries that used it", () => {
    const t = addTransaction({ kind: "expense", amount: 5000, category: "Transport" });
    renameCategory("expense", "Transport", "Okada & bus");
    expect(categoryList("expense")).toContain("Okada & bus");
    expect(categoryList("expense")).not.toContain("Transport");
    expect(get("transactions", t.id)!.category).toBe("Okada & bus");
  });
  it("renames one of your own categories", () => {
    addCategory("expense", "Tailoring", "🧵");
    const t = addTransaction({ kind: "expense", amount: 2000, category: "Tailoring" });
    renameCategory("expense", "Tailoring", "Sewing");
    expect(settings().ownExpense).toEqual(["Sewing"]);
    expect(settings().categoryEmoji.Sewing).toBe("🧵");
    expect(get("transactions", t.id)!.category).toBe("Sewing");
  });
  it("won't rename onto a name that already exists", () => {
    renameCategory("expense", "Transport", "Fuel (car)");
    expect(categoryList("expense")).toContain("Transport");
  });
  it("won't rename the catch-all", () => {
    renameCategory("expense", "Other", "Misc");
    expect(categoryList("expense")).toContain("Other");
  });
  it("renaming a built-in back to its original name forgets the rename", () => {
    renameCategory("expense", "Transport", "Okada");
    renameCategory("expense", "Okada", "Transport");
    expect(categoryList("expense")).toContain("Transport");
    expect(settings().categoryRenames).toEqual({});
  });
});
