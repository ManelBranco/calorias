// moneyState.js
// Estado do Dinheiro: movimentos, orçamentos e objetivos. Como no Carro, cada
// alteração aplica-se primeiro localmente e vai para a fila da conta (se houver).
// O mês mostrado é só local. Os interruptores das fontes automáticas estão nas
// settings da Agenda (guardadas na conta).

import { state, mutate, syncUserId, createId } from "../state.js";
import {
  syncTransactionUpsert, syncTransactionDelete,
  syncBudgetUpsert, syncBudgetDelete,
  syncGoalUpsert, syncGoalDelete,
  getPendingKeys,
} from "../supabase/dataService.js";
import {
  normalizeTransaction, normalizeBudget, normalizeGoal, parseMoneyAmount,
  rowToTransaction, rowToBudget, rowToGoal,
} from "./moneyModel.js";
import { mergeMoneyData } from "../sync/merge.js";
import { updateSettings } from "../agenda/agendaState.js";

const money = () => state.money;

function setMoney(patch) {
  mutate(s => ({ ...s, money: { ...s.money, ...patch } }));
}

// Chama fn(userId) só quando há uma conta para onde enviar.
function withUser(fn) {
  const userId = syncUserId();
  if (userId) fn(userId);
}

const nextPosition = list => list.reduce((max, x) => Math.max(max, x.position), -1) + 1;

// ---------- Movimentos ----------

export function addTransaction(data) {
  const tx = normalizeTransaction({ ...data, id: createId() });
  if (!tx) throw new Error("Movimento inválido");
  setMoney({ transactions: [...money().transactions, tx] });
  withUser(userId => syncTransactionUpsert(tx, userId));
  return tx;
}

export function updateTransaction(id, patch) {
  const current = money().transactions.find(t => t.id === id);
  if (!current) return undefined;
  const updated = normalizeTransaction({ ...current, ...patch, id });
  if (!updated) throw new Error("Movimento inválido");
  setMoney({ transactions: money().transactions.map(t => (t.id === id ? updated : t)) });
  withUser(userId => syncTransactionUpsert(updated, userId));
  return updated;
}

export function removeTransaction(id) {
  const removed = money().transactions.find(t => t.id === id);
  if (!removed) return undefined;
  setMoney({ transactions: money().transactions.filter(t => t.id !== id) });
  withUser(userId => syncTransactionDelete(id, userId));
  return removed;
}

export function restoreTransaction(tx) {
  const restored = normalizeTransaction(tx);
  if (!restored || money().transactions.some(t => t.id === restored.id)) return;
  setMoney({ transactions: [...money().transactions, restored] });
  withUser(userId => syncTransactionUpsert(restored, userId));
}

// ---------- Orçamentos (um por categoria; limit null apaga) ----------

export function setBudget(category, limit) {
  const exists = money().budgets.some(b => b.category === category);
  if (limit === null || limit === undefined) {
    if (!exists) return undefined;
    setMoney({ budgets: money().budgets.filter(b => b.category !== category) });
    withUser(userId => syncBudgetDelete(category, userId));
    return undefined;
  }
  const budget = normalizeBudget({ category, limit });
  if (!budget) throw new Error("Orçamento inválido");
  setMoney({
    budgets: exists
      ? money().budgets.map(b => (b.category === category ? budget : b))
      : [...money().budgets, budget],
  });
  withUser(userId => syncBudgetUpsert(budget, userId));
  return budget;
}

// ---------- Objetivos ----------

export function addGoal(data) {
  const goal = normalizeGoal({ ...data, id: createId(), position: nextPosition(money().goals) });
  if (!goal) throw new Error("Objetivo inválido");
  setMoney({ goals: [...money().goals, goal] });
  withUser(userId => syncGoalUpsert(goal, userId));
  return goal;
}

export function updateGoal(id, patch) {
  const current = money().goals.find(g => g.id === id);
  if (!current) return undefined;
  const updated = normalizeGoal({ ...current, ...patch, id });
  if (!updated) throw new Error("Objetivo inválido");
  setMoney({ goals: money().goals.map(g => (g.id === id ? updated : g)) });
  withUser(userId => syncGoalUpsert(updated, userId));
  return updated;
}

export function removeGoal(id) {
  const removed = money().goals.find(g => g.id === id);
  if (!removed) return undefined;
  setMoney({ goals: money().goals.filter(g => g.id !== id) });
  withUser(userId => syncGoalDelete(id, userId));
  return removed;
}

export function restoreGoal(goal) {
  const restored = normalizeGoal(goal);
  if (!restored || money().goals.some(g => g.id === restored.id)) return;
  setMoney({ goals: [...money().goals, restored] });
  withUser(userId => syncGoalUpsert(restored, userId));
}

// Soma amount (> 0) ao valor poupado, arredondado a 2 casas.
export function addToGoal(id, amount) {
  const current = money().goals.find(g => g.id === id);
  if (!current) return undefined;
  const add = parseMoneyAmount(amount);
  if (add === null) throw new Error("Valor inválido");
  const saved = Math.round((current.saved + add + Number.EPSILON) * 100) / 100;
  return updateGoal(id, { saved });
}

// ---------- Só do dispositivo / da conta ----------

// Só do dispositivo: nunca vai para a fila.
export function setMoneyMonth(ym) {
  if (typeof ym !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) return;
  setMoney({ month: ym });
}

// Interruptor da fonte automática: vive nas settings (conta) e segue o caminho delas.
export function setAutoSource(source, on) {
  const key = source === "diary" ? "moneyAutoDiary" : source === "car" ? "moneyAutoCar" : null;
  if (!key) throw new Error("Fonte inválida");
  return updateSettings({ [key]: !!on });
}

// ---------- Merge no login ----------

const mapRows = (rows, toLocal) => (Array.isArray(rows) ? rows : []).map(toLocal).filter(Boolean);

// Chamada por mergeRemoteState com o mesmo ownerIsNull. Regras em sync/merge.js.
// Põe na fila o que falta enviar e devolve a parte a gravar (sem month, que é local).
export function mergeRemoteMoney(remote, userId, ownerIsNull) {
  const local = money();
  const pending = (table, key) => getPendingKeys(userId, table, key);
  const out = mergeMoneyData({
    remote: {
      transactions: mapRows(remote.moneyTransactions, rowToTransaction),
      budgets: mapRows(remote.moneyBudgets, rowToBudget),
      goals: mapRows(remote.moneyGoals, rowToGoal),
    },
    local: { transactions: local.transactions, budgets: local.budgets, goals: local.goals },
    ownerIsNull,
    pending: {
      transactions: pending("money_transactions", "id"),
      budgets: pending("money_budgets", "category"),
      goals: pending("money_goals", "id"),
    },
  });
  out.toUpload.transactions.forEach(t => syncTransactionUpsert(t, userId));
  out.toUpload.budgets.forEach(b => syncBudgetUpsert(b, userId));
  out.toUpload.goals.forEach(g => syncGoalUpsert(g, userId));
  return { transactions: out.transactions, budgets: out.budgets, goals: out.goals };
}
