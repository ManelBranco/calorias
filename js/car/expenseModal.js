// expenseModal.js
// Janela das despesas do carro (criar, editar, apagar com "Anular").

import { state } from "../state.js";
import { parseDecimal, showToast, todayLocal } from "../utils.js";
import { addExpense, updateExpense, removeExpense, restoreExpense, updateCar, getActiveCar } from "./carState.js";
import { EXPENSE_CATEGORIES } from "./carModel.js";
import { createDialog } from "./dialogs.js";
import { el } from "./carFormat.js";

const $ = selector => document.querySelector(selector);

let dialog = null;
let editingId = null;
let expenseCarId = null;

function setError(message, field) {
  $("#expenseError").textContent = message || "";
  document.querySelectorAll("#expenseForm [aria-invalid]").forEach(n => n.removeAttribute("aria-invalid"));
  if (field) {
    field.setAttribute("aria-invalid", "true");
    field.focus();
  }
}

function readForm() {
  const dateInput = $("#expenseDateInput");
  const amountInput = $("#expenseAmountInput");
  const odoInput = $("#expenseOdometerInput");
  const notesInput = $("#expenseNotesInput");
  const date = dateInput.value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return void setError("Escolhe a data.", dateInput);
  const rawAmount = amountInput.value.trim();
  const amount = rawAmount === "" ? NaN : parseDecimal(rawAmount, NaN);
  if (!(amount > 0 && amount <= 100000)) return void setError("O valor tem de ser maior que 0 e até 100 000 €.", amountInput);
  const odoRaw = odoInput.value.trim().replace(/\s/g, "");
  let odometer = null;
  if (odoRaw !== "") {
    odometer = Number(odoRaw);
    if (!Number.isInteger(odometer) || odometer < 0 || odometer > 100000000) {
      return void setError("Os quilómetros têm de ser um número inteiro (0 ou mais).", odoInput);
    }
  }
  const notes = notesInput.value.trim();
  if (notes.length > 200) return void setError("As notas podem ter até 200 caracteres.", notesInput);
  return { date, category: $("#expenseCategoryInput").value, amount, odometer, notes: notes || null };
}

function offerInspectionUpdate(data) {
  if (data.category !== "inspecao") return;
  const car = state.car.cars.find(c => c.id === expenseCarId);
  if (!car || (car.lastInspectionDate && data.date <= car.lastInspectionDate)) return;
  if (window.confirm("Atualizar a data da última inspeção?")) {
    try { updateCar(car.id, { lastInspectionDate: data.date }); } catch { /* dados inválidos: ignora */ }
  }
}

function handleSubmit(event) {
  event.preventDefault();
  const data = readForm();
  if (!data) return;
  try {
    if (editingId) updateExpense(editingId, data);
    else addExpense({ ...data, carId: expenseCarId });
  } catch {
    setError("Não foi possível guardar. Confirma os dados.");
    return;
  }
  dialog.close();
  showToast("Despesa guardada.");
  offerInspectionUpdate(data);
}

function handleDelete() {
  if (!editingId) return;
  const removed = removeExpense(editingId);
  dialog.close();
  if (!removed) return;
  showToast("Despesa apagada.", { actionLabel: "Anular", onAction: () => restoreExpense(removed) });
}

export function openExpenseModal({ expense, carId } = {}) {
  const current = expense ? state.car.expenses.find(e => e.id === expense.id) || expense : null;
  const car = state.car.cars.find(c => c.id === (current?.carId ?? carId)) || getActiveCar();
  if (!car) return;
  if (!dialog.open()) return;
  editingId = current ? current.id : null;
  expenseCarId = car.id;

  $("#expenseForm").reset();
  setError("");
  $("#expenseModalTitle").textContent = current ? "Editar despesa" : "Registar despesa";
  $("#expenseDateInput").value = current?.date ?? todayLocal();
  $("#expenseCategoryInput").value = current?.category ?? "seguro";
  $("#expenseAmountInput").value = current ? String(current.amount).replace(".", ",") : "";
  $("#expenseOdometerInput").value = current?.odometer ?? "";
  $("#expenseNotesInput").value = current?.notes ?? "";
  $("#expenseDeleteButton").hidden = !current;
  (current ? $("#expenseAmountInput") : $("#expenseCategoryInput")).focus();
}

export function init() {
  $("#expenseCategoryInput").replaceChildren(...Object.entries(EXPENSE_CATEGORIES).map(([value, label]) => {
    const option = el("option", "", label);
    option.value = value;
    return option;
  }));
  dialog = createDialog("expenseModal", { fallbackFocus: "[data-key=expense-add], [data-key=car-cta]" });
  $("#expenseForm").addEventListener("submit", handleSubmit);
  $("#expenseDeleteButton").addEventListener("click", handleDelete);
}
