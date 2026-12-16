// moneyModals.js
// Janelas do Dinheiro: movimento, orçamento e objetivo (criar, editar, apagar com "Anular").

import { state } from "../state.js";
import { showToast, todayLocal } from "../utils.js";
import {
  addTransaction, updateTransaction, removeTransaction, restoreTransaction,
  setBudget, addGoal, updateGoal, removeGoal, restoreGoal,
} from "./moneyState.js";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "./moneyModel.js";
import { createDialog } from "../car/dialogs.js";
import { el, parseAmountText, parseMoneyText, amountToInput, defaultDateFor, formatDate } from "./moneyFormat.js";

const $ = selector => document.querySelector(selector);
const AMOUNT_MSG = "O valor tem de ser maior que 0 e até 1 000 000 €.";
const SAVE_MSG = "Não foi possível guardar. Confirma os dados.";

function setError(prefix, message, field) {
  $(`#${prefix}Error`).textContent = message || "";
  document.querySelectorAll(`#${prefix}Form [aria-invalid]`).forEach(n => n.removeAttribute("aria-invalid"));
  if (field) {
    field.setAttribute("aria-invalid", "true");
    field.focus();
  }
}

// ---------- Movimento ----------

let txDialog = null;
let txEditingId = null;
let txKind = "expense";

function setKind(kind, category) {
  txKind = kind;
  const isExpense = kind === "expense";
  for (const [id, on] of [["#moneyTxKindExpense", isExpense], ["#moneyTxKindIncome", !isExpense]]) {
    $(id).classList.toggle("active", on);
    $(id).setAttribute("aria-pressed", String(on));
  }
  const list = isExpense ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;
  $("#moneyTxCategory").replaceChildren(...list.map(c => {
    const option = el("option", "", `${c.icon} ${c.label}`);
    option.value = c.id;
    return option;
  }));
  $("#moneyTxCategory").value = list.some(c => c.id === category) ? category : list[0].id;
}

function readTx() {
  const amountInput = $("#moneyTxAmount");
  const amount = parseMoneyText(amountInput.value);
  if (Number.isNaN(amount)) return void setError("moneyTx", AMOUNT_MSG, amountInput);
  const date = $("#moneyTxDate").value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return void setError("moneyTx", "Escolhe a data.", $("#moneyTxDate"));
  const note = $("#moneyTxNote").value.trim();
  if (note.length > 200) return void setError("moneyTx", "A nota pode ter até 200 caracteres.", $("#moneyTxNote"));
  return { kind: txKind, amount, category: $("#moneyTxCategory").value, date, note: note || null };
}

function submitTx(event) {
  event.preventDefault();
  const data = readTx();
  if (!data) return;
  let saved;
  try {
    saved = txEditingId ? updateTransaction(txEditingId, data) : addTransaction(data);
  } catch {
    return void setError("moneyTx", SAVE_MSG);
  }
  txDialog.close();
  if (!saved) return void showToast("Este movimento já não existe.");
  const what = data.kind === "expense" ? "Despesa guardada" : "Receita guardada";
  const month = state.money.month;
  const off = data.date.slice(0, 7) !== todayLocal().slice(0, 7) || month !== todayLocal().slice(0, 7);
  showToast(off ? `${what} em ${formatDate(data.date).slice(0, 5)}.` : `${what}.`);
}

function deleteTx() {
  if (!txEditingId) return;
  const removed = removeTransaction(txEditingId);
  txDialog.close();
  if (!removed) return;
  showToast("Movimento apagado.", { actionLabel: "Anular", onAction: () => restoreTransaction(removed) });
}

export function openTransactionModal({ tx, kind = "expense" } = {}) {
  const current = tx ? state.money.transactions.find(t => t.id === tx.id) || tx : null;
  if (!txDialog.open()) return;
  txEditingId = current ? current.id : null;
  $("#moneyTxForm").reset();
  setError("moneyTx", "");
  setKind(current ? current.kind : kind, current?.category);
  $("#moneyTxModalTitle").textContent = current ? "Editar movimento" : (txKind === "expense" ? "Nova despesa" : "Nova receita");
  $("#moneyTxDate").value = current?.date ?? defaultDateFor(state.money.month, todayLocal());
  $("#moneyTxAmount").value = current ? amountToInput(current.amount) : "";
  $("#moneyTxNote").value = current?.note ?? "";
  $("#moneyTxDelete").hidden = !current;
  // Ao editar, o tipo não muda (as categorias são diferentes).
  $("#moneyTxKindExpense").disabled = !!current;
  $("#moneyTxKindIncome").disabled = !!current;
  $("#moneyTxAmount").focus();
}

// ---------- Orçamento ----------

let budgetDialog = null;

function submitBudget(event) {
  event.preventDefault();
  const values = [];
  // Primeiro valida todas as linhas; só guarda se estiverem todas certas.
  for (const c of EXPENSE_CATEGORIES) {
    const input = $(`#moneyBudget-${c.id}`);
    const text = input.value.trim();
    if (text === "") { values.push([c.id, null]); continue; }
    const n = parseMoneyText(text);
    if (Number.isNaN(n)) return void setError("moneyBudget", `${c.label}: ${AMOUNT_MSG}`, input);
    values.push([c.id, n]);
  }
  try {
    values.forEach(([id, limit]) => setBudget(id, limit));
  } catch {
    return void setError("moneyBudget", SAVE_MSG);
  }
  budgetDialog.close();
  showToast("Orçamento guardado.");
}

export function openBudgetModal() {
  if (!budgetDialog.open()) return;
  setError("moneyBudget", "");
  for (const c of EXPENSE_CATEGORIES) {
    const b = state.money.budgets.find(x => x.category === c.id);
    $(`#moneyBudget-${c.id}`).value = b ? amountToInput(b.limit) : "";
  }
  $(`#moneyBudget-${EXPENSE_CATEGORIES[0].id}`).focus();
}

// ---------- Objetivo ----------

let goalDialog = null;
let goalEditingId = null;

function readGoal() {
  const nameInput = $("#moneyGoalName");
  const name = nameInput.value.trim();
  if (name.length < 1 || name.length > 40) return void setError("moneyGoal", "Escreve um nome com até 40 caracteres.", nameInput);
  const targetInput = $("#moneyGoalTarget");
  const target = parseMoneyText(targetInput.value);
  if (Number.isNaN(target)) return void setError("moneyGoal", `Meta: ${AMOUNT_MSG}`, targetInput);
  const savedInput = $("#moneyGoalSaved");
  const savedText = savedInput.value.trim();
  const saved = savedText === "" ? 0 : parseAmountText(savedText);
  if (!(saved >= 0 && saved <= 1000000)) return void setError("moneyGoal", "Já poupado: tem de ser 0 ou mais, até 1 000 000 €.", savedInput);
  return { name, target, saved, deadline: $("#moneyGoalDeadline").value || null };
}

function submitGoal(event) {
  event.preventDefault();
  const data = readGoal();
  if (!data) return;
  let saved;
  try {
    saved = goalEditingId ? updateGoal(goalEditingId, data) : addGoal(data);
  } catch {
    return void setError("moneyGoal", SAVE_MSG);
  }
  goalDialog.close();
  showToast(saved ? "Objetivo guardado." : "Este objetivo já não existe.");
}

function deleteGoal() {
  if (!goalEditingId) return;
  const removed = removeGoal(goalEditingId);
  goalDialog.close();
  if (!removed) return;
  showToast("Objetivo apagado.", { actionLabel: "Anular", onAction: () => restoreGoal(removed) });
}

export function openGoalModal({ goal } = {}) {
  const current = goal ? state.money.goals.find(g => g.id === goal.id) || goal : null;
  if (!goalDialog.open()) return;
  goalEditingId = current ? current.id : null;
  $("#moneyGoalForm").reset();
  setError("moneyGoal", "");
  $("#moneyGoalModalTitle").textContent = current ? "Editar objetivo" : "Novo objetivo";
  $("#moneyGoalName").value = current?.name ?? "";
  $("#moneyGoalTarget").value = current ? amountToInput(current.target) : "";
  $("#moneyGoalSaved").value = current ? amountToInput(current.saved) : "";
  $("#moneyGoalDeadline").value = current?.deadline ?? "";
  $("#moneyGoalDelete").hidden = !current;
  $("#moneyGoalName").focus();
}

export function init() {
  const fallback = "[data-key=money-add-expense]";
  txDialog = createDialog("moneyTxModal", { fallbackFocus: fallback });
  budgetDialog = createDialog("moneyBudgetModal", { fallbackFocus: "[data-key=money-budget]" });
  goalDialog = createDialog("moneyGoalModal", { fallbackFocus: "[data-key=money-goal-add]" });

  $("#moneyTxKindExpense").addEventListener("click", () => setKind("expense"));
  $("#moneyTxKindIncome").addEventListener("click", () => setKind("income"));
  $("#moneyTxForm").addEventListener("submit", submitTx);
  $("#moneyTxDelete").addEventListener("click", deleteTx);

  $("#moneyBudgetFields").replaceChildren(...EXPENSE_CATEGORIES.map(c => {
    const label = el("label");
    label.append(`${c.icon} ${c.label} (€)`);
    const input = el("input");
    input.id = `moneyBudget-${c.id}`;
    input.type = "text";
    input.inputMode = "decimal";
    input.placeholder = "Sem limite";
    label.append(input);
    return label;
  }));
  $("#moneyBudgetForm").addEventListener("submit", submitBudget);

  $("#moneyGoalForm").addEventListener("submit", submitGoal);
  $("#moneyGoalDelete").addEventListener("click", deleteGoal);
}
