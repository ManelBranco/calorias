// gymState.js
// Treinos do plano, treinos feitos, medidas e preferências: primeiro localmente, depois na fila da conta.

import { state, mutate, syncUserId, createId } from "../state.js";
import { syncWorkoutUpsert, syncWorkoutDelete, syncLogUpsert, syncLogDelete, syncMeasureUpsert, syncGymPrefs, getPendingKeys } from "../supabase/dataService.js";
import { mergeCollection } from "../sync/merge.js";
import { updateSettings } from "../agenda/agendaState.js";
import { todayLocal } from "../utils.js";
import {
  normalizeWorkout, normalizeLog, normalizeMeasure, normalizePrefs, rowToWorkout, rowToLog, rowToMeasure, rowToPrefs,
  withWeeks, plannedWorkouts, gymDaysFrom, mergeGymDays,
} from "./gymModel.js";

function withUser(fn) {
  const userId = syncUserId();
  if (userId) fn(userId);
}
const setGym = patch => mutate(s => ({ ...s, gym: { ...s.gym, ...patch } }));
const put = (list, x) => (list.some(y => y.id === x.id) ? list.map(y => (y.id === x.id ? x : y)) : [...list, x]);

// ---------- Leitura ----------

let cache = { logs: null, today: "", value: [] };
export function doneLogs(today = todayLocal()) {
  if (cache.logs !== state.gym.logs || cache.today !== today) cache = { logs: state.gym.logs, today, value: withWeeks(state.gym.logs, today) };
  return cache.value;
}
export const plannedBetween = (start, end, today = todayLocal()) => plannedWorkouts({ workouts: state.gym.workouts, logs: state.gym.logs, today, start, end });

// ---------- Plano ----------

// A Corrida foge aos dias de pernas: quando os dias do plano mudam, passam para lá.
function setWorkouts(workouts) {
  const before = gymDaysFrom(state.gym.workouts), after = gymDaysFrom(workouts);
  setGym({ workouts });
  if (before !== after) updateSettings({ gymDays: mergeGymDays(state.agenda.settings.gymDays, before, after) });
}
export function saveWorkout(data) {
  const w = normalizeWorkout({ createdAt: new Date().toISOString(), ...data, id: data.id ?? createId() });
  if (!w) throw new Error("Treino inválido");
  setWorkouts(put(state.gym.workouts, w));
  withUser(userId => syncWorkoutUpsert(w, userId));
  return w;
}
export function removeWorkout(id) {
  const w = state.gym.workouts.find(x => x.id === id);
  if (!w) return undefined;
  setWorkouts(state.gym.workouts.filter(x => x.id !== id));
  withUser(userId => syncWorkoutDelete(id, userId));
  return w;
}

// ---------- Treinos feitos ----------

export function saveLog(data) {
  const log = normalizeLog({ createdAt: new Date().toISOString(), ...data, id: data.id ?? createId() });
  if (!log) throw new Error("Treino inválido");
  setGym({ logs: put(state.gym.logs, log) });
  withUser(userId => syncLogUpsert(log, userId));
  return log;
}
export function removeLog(id) {
  const log = state.gym.logs.find(x => x.id === id);
  if (!log) return undefined;
  setGym({ logs: state.gym.logs.filter(x => x.id !== id) });
  withUser(userId => syncLogDelete(id, userId));
  return log;
}

// ---------- Medidas e preferências ----------

// Uma medida por dia: a segunda do mesmo dia corrige a primeira.
export function saveMeasure(kind, value, date = todayLocal()) {
  const old = state.gym.measures.find(m => m.kind === kind && m.date === date);
  const m = normalizeMeasure({ id: old?.id ?? createId(), kind, date, value });
  if (!m) throw new Error("Medida inválida");
  setGym({ measures: put(state.gym.measures, m) });
  withUser(userId => syncMeasureUpsert(m, userId));
  return m;
}
export function setPrefs(patch) {
  const prefs = normalizePrefs({ ...state.gym.prefs, ...patch });
  setGym({ prefs });
  withUser(userId => syncGymPrefs(prefs, userId));
}

// Só neste aparelho: nunca vai para a fila.
export const keepSession = session => setGym({ session });

// ---------- Merge no login ----------

export function mergeRemoteGym(remote, userId, ownerIsNull) {
  const merge = (table, rows, map, local, upload) => {
    const { merged, toUpload } = mergeCollection({
      remote: (Array.isArray(rows) ? rows : []).map(map).filter(Boolean), local, ownerIsNull, pendingIds: getPendingKeys(userId, table, "id"),
    });
    toUpload.forEach(x => upload(x, userId));
    return merged;
  };
  const { gym } = state;
  const pending = getPendingKeys(userId, "gym_prefs", "user_id").size > 0;
  const changed = JSON.stringify(gym.prefs) !== JSON.stringify(normalizePrefs(null));
  if (ownerIsNull && !remote.gymPrefs && changed) syncGymPrefs(gym.prefs, userId);
  return {
    ...gym,
    workouts: merge("gym_workouts", remote.gymWorkouts, rowToWorkout, gym.workouts, syncWorkoutUpsert),
    logs: merge("gym_logs", remote.gymLogs, rowToLog, gym.logs, syncLogUpsert),
    measures: merge("body_measures", remote.bodyMeasures, rowToMeasure, gym.measures, syncMeasureUpsert),
    prefs: remote.gymPrefs && !pending ? rowToPrefs(remote.gymPrefs) : gym.prefs,
  };
}
