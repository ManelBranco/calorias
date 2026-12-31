// streakModel.js
// Regras dos hábitos e da chama. Puro (sem DOM nem estado), testável com node --test.
//
// Um dia fica aceso quando tudo o que pedia foi feito, ou se for dia de descanso.
// Um dia falhado apaga a chama, mas pode ser recuperado (até 4 por mês).
// O que cada dia pedia não se volta a calcular: fica gravado se foi concluído,
// para um hábito novo ou um objetivo maior nunca estragarem dias passados.

import { addDays, parseLocalDate } from "../utils.js";

export const MAX_HABITS = 20;
export const EVERY_DAY = 127; // bit 0 = domingo
export const RESTORES_PER_MONTH = 4;
export const RESTORE_WINDOW_DAYS = 7;

const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const asDate = v => (typeof v === "string" && DATE_RE.test(v.slice(0, 10)) ? v.slice(0, 10) : null);

export function normalizeHabit(raw) {
  if (!raw || typeof raw !== "object" || !raw.id) return null;
  const name = String(raw.name ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!name) return null;
  const days = Number(raw.days);
  const startDate = asDate(raw.startDate);
  const endDate = asDate(raw.endDate);
  return {
    id: String(raw.id), name,
    days: Number.isInteger(days) && days >= 1 && days <= EVERY_DAY ? days : EVERY_DAY,
    position: Number.isInteger(Number(raw.position)) ? Number(raw.position) : 0,
    // Intervalo opcional: sem datas, o hábito é para sempre.
    startDate, endDate: startDate && endDate && endDate < startDate ? null : endDate,
  };
}

// key junta hábito e dia, para o merge tratar cada marca como um registo.
export function normalizeCheck(raw) {
  const date = asDate(raw?.date);
  if (!date || !raw.habitId) return null;
  return { key: `${raw.habitId}|${date}`, habitId: String(raw.habitId), date, done: raw.done !== false };
}

export function normalizeStreakDay(raw) {
  const date = asDate(raw?.date);
  return date ? { date, complete: raw.complete === true, rest: raw.rest === true, restored: raw.restored === true } : null;
}

export const habitToRow = (h, userId) => ({ id: h.id, user_id: userId, name: h.name, days: h.days, position: h.position, start_date: h.startDate, end_date: h.endDate });
export const rowToHabit = row => normalizeHabit({ ...row, startDate: row.start_date, endDate: row.end_date });
export const checkToRow = (c, userId) => ({ habit_id: c.habitId, user_id: userId, log_date: c.date, done: c.done });
export const rowToCheck = row => normalizeCheck({ habitId: row.habit_id, date: row.log_date, done: row.done });
export const rowToStreakDay = row => normalizeStreakDay({ ...row, date: row.log_date });

export const isHabitOn = (habit, date) => (habit.days & (1 << parseLocalDate(date).getDay())) !== 0
  && (!habit.startDate || date >= habit.startDate) && (!habit.endDate || date <= habit.endDate);
export const habitsOn = (habits, date) =>
  habits.filter(h => isHabitOn(h, date)).sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));

// O que o dia pede. Aulas e eventos não contam: acabam sozinhos.
export function dayGoals({ today, plan = [], habits = [], checks = [], glasses = 0, waterGoal = 8, foodLogged = false, run = null, useWater = true, useFood = true, useRun = true }) {
  const goals = [];
  const tasks = plan.filter(i => i.canToggle);
  const doneChecks = new Set(checks.filter(c => c.done && c.date === today).map(c => c.habitId));
  const todays = habitsOn(habits, today);
  const group = (kind, total, done) => { if (total) goals.push({ kind, total, done: Math.min(done, total) }); };
  group("tasks", tasks.length, tasks.filter(t => t.done).length);
  group("habits", todays.length, todays.filter(h => doneChecks.has(h.id)).length);
  // Só nos dias em que há corrida marcada (ou já feita).
  if (useRun && run) group("run", 1, run.done ? 1 : 0);
  if (useWater) group("water", waterGoal, glasses);
  // Nunca há um dia sem nada para fazer: sem mais objetivos, conta registar uma refeição.
  if (useFood || !goals.length) group("food", 1, foodLogged ? 1 : 0);
  return goals;
}

export const isComplete = goals => goals.length > 0 && goals.every(g => g.done >= g.total);

const isLit = d => !!d && (d.complete || d.rest || d.restored);

// days: registos da chama. count só soma dias concluídos; descanso e recuperados mantêm-na acesa.
export function streakInfo(days, today) {
  const byDate = new Map(days.map(d => [d.date, d]));
  const day = byDate.get(today);
  const run = from => {
    let count = 0;
    let date = from;
    while (isLit(byDate.get(date))) {
      if (byDate.get(date).complete) count += 1;
      date = addDays(date, -1);
    }
    return { count, stop: date };
  };
  const litToday = isLit(day);
  const current = run(litToday ? today : addDays(today, -1));

  // Falha mais recente: dias por acender entre a sequência atual e a anterior.
  let recover = null;
  const gap = [];
  let date = current.stop;
  while (gap.length < RESTORES_PER_MONTH && !isLit(byDate.get(date))) {
    gap.push(date);
    date = addDays(date, -1);
  }
  const before = run(date);
  if (before.count > 0 && gap.length && gap.at(-1) >= addDays(today, -RESTORE_WINDOW_DAYS)) {
    const used = ym => days.filter(d => d.restored && d.date.startsWith(ym)).length;
    const months = [...new Set(gap.map(d => d.slice(0, 7)))];
    recover = {
      dates: gap.reverse(), count: before.count + current.count,
      possible: months.every(ym => used(ym) + gap.filter(d => d.startsWith(ym)).length <= RESTORES_PER_MONTH),
    };
  }
  return {
    count: current.count, litToday, restToday: day?.rest === true, completeToday: day?.complete === true, recover,
    restoresLeft: Math.max(0, RESTORES_PER_MONTH - days.filter(d => d.restored && d.date.startsWith(today.slice(0, 7))).length),
  };
}

// Os últimos 7 dias, do mais antigo para hoje.
export function lastDays(days, today) {
  const byDate = new Map(days.map(d => [d.date, d]));
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i - 6);
    const d = byDate.get(date);
    const status = d?.complete ? "complete" : d?.rest ? "rest" : d?.restored ? "restored" : date === today ? "open" : "off";
    return { date, status };
  });
}
