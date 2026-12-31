// runState.js
// Planos e corridas: aplica-se primeiro localmente e vai para a fila da conta (se houver).

import { state, mutate, syncUserId, createId } from "../state.js";
import { syncPlanUpsert, syncRunUpsert, syncRunDelete, getPendingKeys } from "../supabase/dataService.js";
import { mergeCollection } from "../sync/merge.js";
import { todayLocal } from "../utils.js";
import { normalizePlan, normalizeRun, rowToPlan, rowToRun, activePlan } from "./runModel.js";
import { planState, adaptedRuns } from "./runPlan.js";

function withUser(fn) {
  const userId = syncUserId();
  if (userId) fn(userId);
}

const setRun = patch => mutate(s => ({ ...s, run: { ...s.run, ...patch } }));

// ---------- Leitura ----------

// As contas do plano só se repetem quando o plano, as corridas, os dias de ginásio ou o dia mudam.
let cache = { key: [], value: null };
export function currentPlan(today = todayLocal()) {
  const key = [state.run.plans, state.run.runs, state.agenda.settings.gymDays, today];
  if (!key.every((k, i) => k === cache.key[i])) {
    const plan = activePlan(state.run.plans);
    cache = { key, value: plan ? planState(plan, state.run.runs, today, state.agenda.settings.gymDays) : null };
  }
  return cache.value;
}

export const upcomingRuns = (today = todayLocal()) => adaptedRuns(currentPlan(today), state.run.runs, today);

// A corrida de hoje para a chama: null se não há nada marcado para hoje.
// Com dor não pede nada, e uma caminhada também cumpre: a chama nunca empurra ninguém a correr.
export function runGoalToday(today = todayLocal()) {
  if (!activePlan(state.run.plans)) return null;
  if (state.run.runs.some(r => r.date === today)) return { done: true };
  return upcomingRuns(today).some(r => r.date === today && !r.moved && r.kind !== "walk") ? { done: false } : null;
}

// ---------- Planos ----------

function savePlan(plan) {
  setRun({ plans: [...state.run.plans.filter(p => p.id !== plan.id), plan] });
  withUser(userId => syncPlanUpsert(plan, userId));
}

// Termina o que estiver ativo. Os planos nunca se apagam: ficam no histórico.
export function endPlans() {
  const today = todayLocal();
  const finished = currentPlan()?.finish;
  const current = activePlan(state.run.plans);
  state.run.plans.filter(p => p.status === "active").forEach(p => savePlan({
    ...p, status: p === current && finished ? "done" : "stopped", endedOn: p === current && finished ? finished.run.date : today,
  }));
}

export function startPlan(data) {
  const plan = normalizePlan({ ...data, id: createId(), status: "active", paceMin: null, endedOn: null, createdAt: new Date().toISOString() });
  if (!plan) throw new Error("Plano inválido");
  endPlans();
  savePlan(plan);
  return plan;
}

export function setPaceMin(paceMin) {
  const plan = activePlan(state.run.plans);
  const next = plan && normalizePlan({ ...plan, paceMin });
  if (next) savePlan(next);
}

// ---------- Corridas ----------

export function saveRun(data, id = null) {
  const current = id ? state.run.runs.find(r => r.id === id) : null;
  const run = normalizeRun({
    planId: activePlan(state.run.plans)?.id ?? null, createdAt: new Date().toISOString(),
    ...current, ...data, id: current?.id ?? createId(),
  });
  if (!run) throw new Error("Corrida inválida");
  setRun({ runs: [...state.run.runs.filter(r => r.id !== run.id), run] });
  withUser(userId => syncRunUpsert(run, userId));
  return run;
}

export function removeRun(id) {
  const run = state.run.runs.find(r => r.id === id);
  if (!run) return undefined;
  setRun({ runs: state.run.runs.filter(r => r.id !== id) });
  withUser(userId => syncRunDelete(id, userId));
  return run;
}

export function restoreRun(run) {
  if (state.run.runs.some(r => r.id === run.id)) return;
  setRun({ runs: [...state.run.runs, run] });
  withUser(userId => syncRunUpsert(run, userId));
}

// ---------- Merge no login ----------

export function mergeRemoteRun(remote, userId, ownerIsNull) {
  const rows = (list, map) => (Array.isArray(list) ? list : []).map(map).filter(Boolean);
  const plans = mergeCollection({
    remote: rows(remote.runPlans, rowToPlan), local: state.run.plans, ownerIsNull,
    pendingIds: getPendingKeys(userId, "run_plans", "id"),
  });
  const runs = mergeCollection({
    remote: rows(remote.runs, rowToRun), local: state.run.runs, ownerIsNull,
    pendingIds: getPendingKeys(userId, "runs", "id"),
  });
  plans.toUpload.forEach(p => syncPlanUpsert(p, userId));
  runs.toUpload.forEach(r => syncRunUpsert(r, userId));
  return { plans: plans.merged, runs: runs.merged };
}
