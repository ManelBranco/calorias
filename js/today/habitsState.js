// habitsState.js
// Hábitos, marcas e chama: aplica-se primeiro localmente e vai para a fila da conta (se houver).

import { state, mutate, batch, syncUserId, getUserId, createId, isDemo } from "../state.js";
import {
  syncHabitUpsert, syncHabitDelete, syncCheckUpsert, syncStreakDay,
  getPendingKeys, getPendingRows, isSyncSessionArmed, CHECK_HISTORY_DAYS,
} from "../supabase/dataService.js";
import { mergeCollection } from "../sync/merge.js";
import { todayLocal, toLocalDateString, parseLocalDate, addDays } from "../utils.js";
import { dayPlan } from "./todayModel.js";
import { areaOf } from "./areasModel.js";
import { runGoalToday, currentPlan } from "../run/runState.js";
import { glassesOn } from "./waterModel.js";
import { stepsOn, lateStepsCount } from "../run/stepsModel.js";
import {
  normalizeHabit, normalizeCheck, normalizeStreakDay, rowToHabit, rowToCheck, rowToStreakDay,
  dayGoals, isComplete, streakInfo, emptyDays, splitHabit, MAX_HABITS,
} from "./streakModel.js";

function withUser(fn) {
  const userId = syncUserId();
  if (userId) fn(userId);
}

// ---------- Hábitos ----------

function putHabit(habit) {
  if (!habit) throw new Error("Hábito inválido");
  mutate(s => ({ ...s, habits: [...s.habits.filter(h => h.id !== habit.id), habit] }));
  withUser(userId => syncHabitUpsert(habit, userId));
  return habit;
}

// data: { id?, name, days, startDate, endDate, startTime, endTime, event, area }. O que faltar fica como estava.
export function saveHabit({ id, ...data }) {
  const today = todayLocal();
  const current = state.habits.find(h => h.id === id);
  const active = state.habits.filter(h => !h.endDate || h.endDate >= today).length;
  if (!current && active >= MAX_HABITS) throw new Error("Demasiados hábitos");
  const position = current?.position ?? state.habits.reduce((max, h) => Math.max(max, h.position), -1) + 1;
  // Um hábito novo só conta a partir de hoje.
  const startDate = current ? data.startDate ?? null : data.startDate ?? today;
  const habit = normalizeHabit({ ...current, ...data, startDate, id: current?.id ?? createId(), position });
  const split = habit && current && splitHabit(current, habit, state.habitChecks, today, createId());
  if (!split) return putHabit(habit);
  return batch(() => {
    putHabit(split.old);
    putHabit(split.next);
    // A marca muda de hábito: no antigo deixa de contar, senão somava duas vezes.
    split.checks.forEach(c => { putCheck({ ...c, habitId: current.id, done: false, skipped: false }); putCheck(c); });
    return split.next;
  });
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
  putCheck({ habitId, date, done: !state.habitChecks.some(c => c.habitId === habitId && c.date === date && c.done) });
}

// Tira (ou volta a pôr) o hábito só nesse dia.
// Devolve como desfazer.
export function skipHabit(habitId, date) {
  const before = state.habitChecks.find(c => c.habitId === habitId && c.date === date);
  putCheck({ habitId, date, done: false, skipped: true });
  return () => putCheck(before ?? { habitId, date, done: false });
}

// Acaba o hábito na véspera; se ainda não tinha começado, apaga-o. Devolve como desfazer.
export function endHabit(id, date) {
  const habit = state.habits.find(h => h.id === id);
  if (!habit) return () => {};
  if (habit.startDate && habit.startDate >= date) {
    const removed = removeHabit(id);
    return () => restoreHabit(removed);
  }
  putHabit({ ...habit, endDate: addDays(date, -1) });
  return () => putHabit(habit);
}

function putCheck(raw) {
  const check = normalizeCheck(raw);
  const oldest = addDays(todayLocal(), -CHECK_HISTORY_DAYS);
  mutate(s => ({ ...s, habitChecks: [...s.habitChecks.filter(c => c.key !== check.key && c.date >= oldest), check] }));
  withUser(userId => syncCheckUpsert(check, userId));
}

// ---------- Chama ----------

// De uma só vez, para não redesenhar o ecrã a cada dia.
function setDays(dates, fields) {
  if (!dates.length) return;
  const changed = dates.map(date => ({ ...(state.streakDays.find(d => d.date === date) ?? normalizeStreakDay({ date })), ...fields }));
  mutate(s => ({ ...s, streakDays: [...s.streakDays.filter(d => !dates.includes(d.date)), ...changed] }));
  withUser(userId => dates.forEach(date => syncStreakDay(date, fields, userId)));
}
const setDay = (date, fields) => setDays([date], fields);

export const setRest = rest => setDay(todayLocal(), { rest });

// Recupera os dias falhados que a chama oferece. Devolve false se já não for possível.
export function recoverStreak() {
  const { recover } = streakInfo(state.streakDays, todayLocal());
  if (!recover?.possible) return false;
  recover.dates.forEach(date => setDay(date, { restored: true }));
  return true;
}

export function todaysGoals(now = new Date()) {
  const today = toLocalDateString(now);
  const past = today < todayLocal();
  const { entries, lists, listItems, timetable, settings } = state.agenda;
  // Uma área em pausa continua no plano do dia, mas não conta para a chama.
  const paused = new Set(settings.areas.filter(a => a.paused).map(a => a.id));
  const counts = (area, title) => !paused.has(areaOf(area, title));
  return dayGoals({
    today, plan: dayPlan({ now, events: timetable.events, entries: entries.filter(e => counts(e.area, e.title)), lists, listItems }),
    habits: state.habits.filter(h => counts(h.area, h.name)), checks: state.habitChecks,
    glasses: glassesOn(state.water, today), waterGoal: settings.waterGoal,
    steps: stepsOn(state.steps, today), stepGoal: settings.streakSteps && !paused.has("body") ? settings.stepGoal : null,
    foodLogged: state.items.some(i => i.date === today),
    run: paused.has("body") ? null : past ? pastRun(today) : runGoalToday(today),
    useWater: settings.streakWater, useFood: settings.streakFood, useRun: settings.streakRun,
  });
}

const pastRun = date => (currentPlan()?.weeks ?? []).some(w => w.sessions?.some(s => s.date === date))
  ? { done: state.run.runs.some(r => r.date === date) } : null;

// Grava se o dia de hoje está concluído. Corre a cada alteração, em qualquer separador.
// Devolve true quando o dia acabou de ficar completo.
// Com sessão, espera pelo merge do login: antes disso os dados locais podem estar atrasados.
export function evaluateToday() {
  // Na demonstração a chama mostra só o que foi escrito no painel.
  if (isDemo) return false;
  const userId = getUserId() ?? state.ownerId;
  if (userId && !isSyncSessionArmed(userId) && navigator.onLine) return false;
  const today = todayLocal();
  // Dias que ficaram para trás sem nada para fazer não apagam a chama.
  setDays(emptyDays(state.streakDays, today, date => todaysGoals(parseLocalDate(date)).length > 0), { rest: true });
  const complete = isComplete(todaysGoals());
  const stored = state.streakDays.find(d => d.date === today)?.complete ?? false;
  if (complete !== stored) setDay(today, { complete });
  return complete && !stored;
}

// Os passos podem chegar do telemóvel depois do dia acabar: se ontem ficou cumprido com eles, acende a chama.
// Nunca apaga um dia.
export function evaluateYesterday() {
  const { stepGoal, streakSteps } = state.agenda.settings;
  const date = addDays(todayLocal(), -1);
  if (isDemo || !streakSteps || !lateStepsCount(state.streakDays, date, stepsOn(state.steps, date), stepGoal)) return;
  if (isComplete(todaysGoals(parseLocalDate(date)))) setDay(date, { complete: true });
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
