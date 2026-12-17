process.env.TZ = "Europe/Lisbon";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EXPENSE_CATEGORIES, INCOME_CATEGORIES, normalizeTransaction, normalizeBudget, normalizeGoal,
  transactionToRow, rowToTransaction, budgetToRow, rowToBudget, goalToRow, rowToGoal,
} from "../js/money/moneyModel.js";

test("categorias do spec", () => {
  assert.equal(EXPENSE_CATEGORIES.length, 8);
  assert.equal(INCOME_CATEGORIES.length, 3);
  assert.deepEqual(INCOME_CATEGORIES[0], { id: "salario", label: "Salário/Mesada", icon: "briefcase" });
});

test("normalizeTransaction", () => {
  const ok = normalizeTransaction({ kind: "expense", amount: "12,5", category: "lazer", date: "2026-12-10" });
  assert.equal(ok.amount, 12.5);
  assert.equal(ok.note, null);
  assert.ok(ok.id);
  const base = { kind: "expense", category: "lazer", date: "2026-12-10" };
  assert.equal(normalizeTransaction({ ...base, amount: 0.004 }), null);
  assert.equal(normalizeTransaction({ ...base, amount: 1, category: "salario" }), null);
  assert.equal(normalizeTransaction({ ...base, amount: 1, note: "x".repeat(201) }), null);
  assert.equal(normalizeTransaction({ ...base, amount: 1, note: "x".repeat(200) }).note.length, 200);
  assert.equal(normalizeTransaction({ ...base, amount: 1, date: "2026-02-30" }), null);
  assert.equal(normalizeTransaction({ ...base, amount: 1000001 }), null);
  assert.equal(normalizeTransaction({ ...base, amount: 1, kind: "x" }), null);
  assert.equal(normalizeTransaction({ kind: "income", amount: 5, category: "bolsa", date: "2026-12-01" }).kind, "income");
});

test("round-trip do movimento", () => {
  const t = normalizeTransaction({ kind: "income", amount: 99.99, category: "bolsa", date: "2026-12-01", note: "Dez" });
  const row = transactionToRow(t, "u1");
  assert.equal(row.user_id, "u1");
  assert.equal(row.tx_date, "2026-12-01");
  assert.deepEqual(rowToTransaction({ ...row, amount: "99.99", created_at: "x" }), t);
});

test("orçamento", () => {
  assert.equal(normalizeBudget({ category: "lazer", limit: 0 }), null);
  assert.equal(normalizeBudget({ category: "salario", limit: 50 }), null);
  const b = normalizeBudget({ category: "lazer", limit: "150" });
  assert.deepEqual(b, { category: "lazer", limit: 150 });
  assert.deepEqual(rowToBudget(budgetToRow(b, "u1")), b);
  assert.deepEqual(budgetToRow(b, "u1"), { user_id: "u1", category: "lazer", monthly_limit: 150 });
});

test("objetivo", () => {
  assert.equal(normalizeGoal({ name: "  ", target: 100 }), null);
  assert.equal(normalizeGoal({ name: "x".repeat(41), target: 100 }), null);
  assert.equal(normalizeGoal({ name: "Viagem", target: 0 }), null);
  const over = normalizeGoal({ name: "Viagem", target: 100, saved: 150 });
  assert.equal(over.saved, 150);
  assert.equal(normalizeGoal({ name: "V", target: 100 }).saved, 0);
  assert.equal(normalizeGoal({ name: "V", target: 100, saved: -1 }), null);
  const g = normalizeGoal({ name: "Viagem", target: 500, saved: 20.5, deadline: "2027-06-01", position: 2 });
  assert.deepEqual(rowToGoal({ ...goalToRow(g, "u1"), saved: "20.50" }), g);
  assert.equal(normalizeGoal({ name: "V", target: 1, deadline: "lixo" }).deadline, null);
});
