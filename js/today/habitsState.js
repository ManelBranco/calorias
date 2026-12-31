// habitsState.js
// Hábitos, marcas e chama: aplica-se primeiro localmente e vai para a fila da conta (se houver).

import { state, mutate, syncUserId, getUserId, createId, isDemo } from "../state.js";
import {
  syncHabitUpsert, syncHabitDelete, syncCheckUpsert, syncStreakDay,
  getPendingKeys, getPendingRows, isSyncSessionArmed, CHECK_HISTORY_DAYS,
} from "../supabase/dataService.js";
import { mergeCollection } from "../sync/merge.js";
import { todayLocal, addDays } from "../utils.js";
import { dayPlan } from "./todayModel.js";
import { runGoalToday } from "../run/runState.js";
import { glassesOn } from "./waterModel.js";
import {
  normalizeHabit, normalizeCheck, normalizeStreakDay, rowToHabit, rowToCheck, rowToStreakDay,
  dayGoals, isComplete, streakInfo, MAX_HABITS,
} from "./streakModel.js";

function withUser(fn) {
  const userId = syncUserId();
  if (userId) fn(userId);
}

// ---------- Hábitos ----------

export function saveHabit({ id, name, days, startDate = null, endDate = null }) {
  const current = state.habits.find(h => h.id === id);
  if (!current && state.habits.length >= MAX_HABITS) throw new Error("Demasiados hábitos");
  const position = current?.position ?? state.habits.reduce((max, h) => Math.max(max, h.position), -1) + 1;
  const habit = normalizeHabit({ id: current?.id ?? createId(), name, days, position, startDate, endDate });
  if (!habit) throw new Error("Hábito inválido");
  mutate(s => ({ ...s, habits: [...s.habits.filter(h => h.id !== habit.id), habit] }));
  withUser(userId => syncHabitUpsert(habit, userId));
  return habit;
}

export function removeHabit(id) {
  const habit = state.habits.find(h => h.id === id);
  if (!habit) return undefined;
  const checks = state.habitChecks.filter(c => c.habitId === id);
  // No servidor as marcas caem em cascata.
  mutate(s => ({ ...s, habits: s.habits.filter(h => h.id !== id), habitChecks: s.habitChecks.filter(c => c.habitId !== id) }));
  withUser(userId => syncHabitDelete(id, userId));
  return { habit, checks };
}

export function restoreHabit({ habit, checks }) {
  if (state.habits.some(h => h.id === habit.id)) return;
  mutate(s => ({ ...s, habits: [...s.habits, habit], habitChecks: [...s.habitChecks, ...checks] }));
  withUser(userId => {
    syncHabitUpsert(habit, userId);
    checks.forEach(c => syncCheckUpsert(c, userId));
  });
}

export function toggleHabit(habitId, date) {
  const done = !state.habitChecks.some(c => c.habitId === habitId && c.date === date && c.done);
  const check = normalizeCheck({ habitId, date, done });
  const oldest = addDays(todayLocal(), -CHECK_HISTORY_DAYS);
  mutate(s => ({ ...s, habitChecks: [...s.habitChecks.filter(c => c.key !== check.key && c.date >= oldest), check] }));
  withUser(userId => syncCheckUpsert(check, userId));
}

// ---------- Chama ----------

function setDay(date, fields) {
  const current = state.streakDays.find(d => d.date === date) ?? normalizeStreakDay({ date });
  mutate(s => ({ ...s, streakDays: [...s.streakDays.filter(d => d.date !== date), { ...current, ...fields }] }));
  withUser(userId => syncStreakDay(date, fields, userId));
}

export const setRest = rest => setDay(todayLocal(), { rest });

// Recupera os dias falhados que a chama oferece. Devolve false se já não for possível.
export function recoverStreak() {
  const { recover } = streakInfo(state.streakDays, todayLocal());
  if (!recover?.possible) return false;
  recover.dates.forEach(date => setDay(date, { restored: true }));
  return true;
}

export function todaysGoals(now = new Date()) {
  const today = todayLocal();
  const { entries, lists, listItems, timetable, settings } = state.agenda;
  return dayGoals({
    today, plan: dayPlan({ now, events: timetable.events, entries, lists, listItems }),
    habits: state.habits, checks: state.habitChecks,
    glasses: glassesOn(state.water, today), waterGoal: settings.waterGoal,
    foodLogged: state.items.some(i => i.date === today),
    run: runGoalToday(today),
    useWater: settings.streakWater, useFood: settings.streakFood, useRun: settings.streakRun,
  });
}

// Grava se o dia de hoje está concluído. Corre a cada alteração, em qualquer separador.
// Devolve true quando o dia acabou de ficar completo.
// Com sessão, espera pelo merge do login: antes disso os dados locais podem estar atrasados.
export function evaluateToday() {
  // Na demonstração a chama mostra só o que foi escrito no painel.
  if (isDemo) return false;
  const userId = getUserId() ?? state.ownerId;
  if (userId && !isSyncSessionArmed(userId) && navigator.onLine) return false;
  const today = todayLocal();
  const complete = isComplete(todaysGoals());
  const stored = state.streakDays.find(d => d.date === today)?.complete ?? false;
  if (complete !== stored) setDay(today, { complete });
  return complete && !stored;
}

// ---------- Merge no login ----------

export function mergeRemoteHabits(remote, userId, ownerIsNull) {
  const rows = (list, map) => (Array.isArray(list) ? list : []).map(map).filter(Boolean);
  const habits = mergeCollection({
    remote: rows(remote.habits, rowToHabit), local: state.habits, ownerIsNull,
    pendingIds: getPendingKeys(userId, "habits", "id"),
  });
  const ids = new Set(habits.merged.map(h => h.id));
  const checks = mergeCollection({
    remote: rows(remote.habitChecks, rowToCheck), local: state.habitChecks, ownerIsNull, key: "key",
    pendingIds: new Set(getPendingRows(userId, "habit_checks").map(r => `${r.habit_id}|${r.log_date}`)),
  });
  const days = mergeStreakDays(rows(remote.streakDays, rowToStreakDay), userId, ownerIsNull);
  habits.toUpload.forEach(h => syncHabitUpsert(h, userId));
  checks.toUpload.filter(c => ids.has(c.habitId)).forEach(c => syncCheckUpsert(c, userId));
  days.toUpload.forEach(({ date, ...fields }) => syncStreakDay(date, fields, userId));
  return { habits: habits.merged, habitChecks: checks.merged.filter(c => ids.has(c.habitId)), streakDays: days.merged };
}

// Campo a campo: só o que está por enviar deste aparelho vence o que veio da conta.
function mergeStreakDays(remote, userId, ownerIsNull) {
  if (ownerIsNull) return mergeCollection({ remote, local: state.streakDays, ownerIsNull, pendingIds: new Set(), key: "date" });
  const byDate = new Map(remote.map(d => [d.date, d]));
  for (const { user_id, log_date, updated_at, ...fields } of getPendingRows(userId, "streak_days")) {
    byDate.set(log_date, { ...(byDate.get(log_date) ?? normalizeStreakDay({ date: log_date })), ...fields });
  }
  return { merged: [...byDate.values()], toUpload: [] };
}
