// carState.js
// Estado do Carro: carros, abastecimentos e despesas. Como na Agenda, cada
// alteração aplica-se primeiro localmente e vai para a fila da conta (se houver).
// activeCarId é só local: nunca vai para a fila.

import { state, mutate, syncUserId, createId } from "../state.js";
import {
  syncCarUpsert, syncCarDelete,
  syncRefuelUpsert, syncRefuelDelete,
  syncExpenseUpsert, syncExpenseDelete,
  getPendingKeys,
} from "../supabase/dataService.js";
import {
  normalizeCar, normalizeRefuel, normalizeExpense,
  rowToCar, rowToRefuel, rowToExpense,
} from "./carModel.js";
import { mergeCarData } from "../sync/merge.js";

const car = () => state.car;

function setCar(patch) {
  mutate(s => ({ ...s, car: { ...s.car, ...patch } }));
}

// Chama fn(userId) só quando há uma conta para onde enviar.
function withUser(fn) {
  const userId = syncUserId();
  if (userId) fn(userId);
}

const nextPosition = list => list.reduce((max, x) => Math.max(max, x.position), -1) + 1;

// ---------- Carros ----------

export function addCar(data) {
  const created = normalizeCar({ ...data, id: createId(), position: nextPosition(car().cars) });
  if (!created) throw new Error("Carro inválido");
  setCar({ cars: [...car().cars, created] });
  withUser(userId => syncCarUpsert(created, userId));
  return created;
}

export function updateCar(id, patch) {
  const current = car().cars.find(c => c.id === id);
  if (!current) return undefined;
  const updated = normalizeCar({ ...current, ...patch, id });
  if (!updated) throw new Error("Carro inválido");
  setCar({ cars: car().cars.map(c => (c.id === id ? updated : c)) });
  withUser(userId => syncCarUpsert(updated, userId));
  return updated;
}

// No servidor os abastecimentos e despesas caem em cascata: só o carro vai
// para a fila. Localmente são removidos à mão.
export function removeCar(id) {
  const removedCar = car().cars.find(c => c.id === id);
  if (!removedCar) return { car: undefined, refuels: [], expenses: [] };
  const refuels = car().refuels.filter(r => r.carId === id);
  const expenses = car().expenses.filter(e => e.carId === id);
  setCar({
    cars: car().cars.filter(c => c.id !== id),
    refuels: car().refuels.filter(r => r.carId !== id),
    expenses: car().expenses.filter(e => e.carId !== id),
    activeCarId: car().activeCarId === id ? null : car().activeCarId,
  });
  withUser(userId => syncCarDelete(id, userId));
  return { car: removedCar, refuels, expenses };
}

// "Anular" de removeCar: o carro vai primeiro para a fila (chave estrangeira).
export function restoreCar({ car: removedCar, refuels, expenses } = {}) {
  const restored = normalizeCar(removedCar);
  if (!restored || car().cars.some(c => c.id === restored.id)) return;
  const refuelIds = new Set(car().refuels.map(r => r.id));
  const expenseIds = new Set(car().expenses.map(e => e.id));
  const restoredRefuels = (refuels || [])
    .map(normalizeRefuel)
    .filter(r => r && r.carId === restored.id && !refuelIds.has(r.id));
  const restoredExpenses = (expenses || [])
    .map(normalizeExpense)
    .filter(e => e && e.carId === restored.id && !expenseIds.has(e.id));
  setCar({
    cars: [...car().cars, restored],
    refuels: [...car().refuels, ...restoredRefuels],
    expenses: [...car().expenses, ...restoredExpenses],
  });
  withUser(userId => {
    syncCarUpsert(restored, userId);
    restoredRefuels.forEach(r => syncRefuelUpsert(r, userId));
    restoredExpenses.forEach(e => syncExpenseUpsert(e, userId));
  });
}

export function setActiveCar(id) {
  setCar({ activeCarId: car().cars.some(c => c.id === id) ? id : null });
}

// O carro ativo se existir; senão o de menor position.
export function getActiveCar() {
  const { cars, activeCarId } = car();
  const active = cars.find(c => c.id === activeCarId);
  if (active) return active;
  return cars.reduce((best, c) => (!best || c.position < best.position ? c : best), null);
}

// ---------- Abastecimentos ----------

export function addRefuel(data) {
  if (!car().cars.some(c => c.id === data?.carId)) throw new Error("Carro inexistente");
  const refuel = normalizeRefuel({ ...data, id: createId() });
  if (!refuel) throw new Error("Abastecimento inválido");
  setCar({ refuels: [...car().refuels, refuel] });
  withUser(userId => syncRefuelUpsert(refuel, userId));
  return refuel;
}

export function updateRefuel(id, patch) {
  const current = car().refuels.find(r => r.id === id);
  if (!current) return undefined;
  const updated = normalizeRefuel({ ...current, ...patch, id, carId: current.carId });
  if (!updated) throw new Error("Abastecimento inválido");
  setCar({ refuels: car().refuels.map(r => (r.id === id ? updated : r)) });
  withUser(userId => syncRefuelUpsert(updated, userId));
  return updated;
}

export function removeRefuel(id) {
  const removed = car().refuels.find(r => r.id === id);
  if (!removed) return undefined;
  setCar({ refuels: car().refuels.filter(r => r.id !== id) });
  withUser(userId => syncRefuelDelete(id, userId));
  return removed;
}

export function restoreRefuel(refuel) {
  const restored = normalizeRefuel(refuel);
  if (!restored || car().refuels.some(r => r.id === restored.id)) return;
  if (!car().cars.some(c => c.id === restored.carId)) return;
  setCar({ refuels: [...car().refuels, restored] });
  withUser(userId => syncRefuelUpsert(restored, userId));
}

// ---------- Despesas ----------

export function addExpense(data) {
  if (!car().cars.some(c => c.id === data?.carId)) throw new Error("Carro inexistente");
  const expense = normalizeExpense({ ...data, id: createId() });
  if (!expense) throw new Error("Despesa inválida");
  setCar({ expenses: [...car().expenses, expense] });
  withUser(userId => syncExpenseUpsert(expense, userId));
  return expense;
}

export function updateExpense(id, patch) {
  const current = car().expenses.find(e => e.id === id);
  if (!current) return undefined;
  const updated = normalizeExpense({ ...current, ...patch, id, carId: current.carId });
  if (!updated) throw new Error("Despesa inválida");
  setCar({ expenses: car().expenses.map(e => (e.id === id ? updated : e)) });
  withUser(userId => syncExpenseUpsert(updated, userId));
  return updated;
}

export function removeExpense(id) {
  const removed = car().expenses.find(e => e.id === id);
  if (!removed) return undefined;
  setCar({ expenses: car().expenses.filter(e => e.id !== id) });
  withUser(userId => syncExpenseDelete(id, userId));
  return removed;
}

export function restoreExpense(expense) {
  const restored = normalizeExpense(expense);
  if (!restored || car().expenses.some(e => e.id === restored.id)) return;
  if (!car().cars.some(c => c.id === restored.carId)) return;
  setCar({ expenses: [...car().expenses, restored] });
  withUser(userId => syncExpenseUpsert(restored, userId));
}

// ---------- Merge no login ----------

const mapRows = (rows, toLocal) => (Array.isArray(rows) ? rows : []).map(toLocal).filter(Boolean);

// Chamada por mergeRemoteState com o mesmo ownerIsNull. Regras em sync/merge.js.
// Põe na fila o que falta enviar (carros, abastecimentos, despesas) e devolve a
// parte a gravar; quem chama grava-a junto com o ownerId num único commit.
// activeCarId não é devolvido: o local mantém-se.
export function mergeRemoteCar(remote, userId, ownerIsNull) {
  const local = car();
  const pending = table => getPendingKeys(userId, table, "id");
  const out = mergeCarData({
    remote: {
      cars: mapRows(remote.cars, rowToCar),
      refuels: mapRows(remote.refuels, rowToRefuel),
      expenses: mapRows(remote.expenses, rowToExpense),
    },
    local: { cars: local.cars, refuels: local.refuels, expenses: local.expenses },
    ownerIsNull,
    pending: { cars: pending("cars"), refuels: pending("car_refuels"), expenses: pending("car_expenses") },
  });
  out.toUpload.cars.forEach(c => syncCarUpsert(c, userId));
  out.toUpload.refuels.forEach(r => syncRefuelUpsert(r, userId));
  out.toUpload.expenses.forEach(e => syncExpenseUpsert(e, userId));
  return { cars: out.cars, refuels: out.refuels, expenses: out.expenses };
}
