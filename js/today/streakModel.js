// streakModel.js
// Regras dos hábitos e da chama. Puro (sem DOM nem estado), testável com node --test.
//
// Um dia fica aceso com 70% do que pedia feito, ou se for dia de descanso.
// Um dia falhado apaga a chama, mas pode ser recuperado (até 4 por mês).
// O que cada dia pedia não se volta a calcular: fica gravado se foi concluído,
// para um hábito novo ou um objetivo maior nunca estragarem dias passados.

import { addDays, parseLocalDate } from "../utils.js";

export const MAX_HABITS = 20;
export const EVERY_DAY = 127; // bit 0 = domingo
export const RESTORES_PER_MONTH = 4;
export const RESTORE_WINDOW_DAYS = 7;

export const FLAME_PERCENT = 70;

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const asTime = v => (typeof v === "string" && TIME_RE.test(v.slice(0, 5)) ? v.slice(0, 5) : null);
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const asDate = v => (typeof v === "string" && DATE_RE.test(v.slice(0, 10)) ? v.slice(0, 10) : null);

export function normalizeHabit(raw) {
  if (!raw || typeof raw !== "object" || !raw.id) return null;
  const name = String(raw.name ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!name) return null;
  const days = Number(raw.days);
  const startDate = asDate(raw.startDate);
  const endDate = asDate(raw.endDate);
  const startTime = asTime(raw.startTime);
  const endTime = startTime && asTime(raw.endTime) > startTime ? asTime(raw.endTime) : null;
  return {
    id: String(raw.id), name,
    days: Number.isInteger(days) && days >= 1 && days <= EVERY_DAY ? days : EVERY_DAY,
    position: Number.isInteger(Number(raw.position)) ? Number(raw.position) : 0,
    // Intervalo opcional: sem datas, o hábito é para sempre.
    startDate, endDate: startDate && endDate && endDate < startDate ? null : endDate,
    // Com hora aparece no plano do dia. Um evento passa sozinho e não conta para a chama.
    startTime, endTime, event: raw.event === true && !!endTime,
    area: typeof raw.area === "string" && raw.area ? raw.area.slice(0, 20) : null,
  };
}

// skipped: nesse dia o hábito não se aplica (tirado ou mudado para outro dia).
// key junta hábito e dia, para o merge tratar cada marca como um registo.
export function normalizeCheck(raw) {
  const date = asDate(raw?.date);
  if (!date || !raw.habitId) return null;
  return { key: `${raw.habitId}|${date}`, habitId: String(raw.habitId), date, done: raw.done !== false && raw.skipped !== true, skipped: raw.skipped === true };
}

export function normalizeStreakDay(raw) {
  const date = asDate(raw?.date);
  return date ? { date, complete: raw.complete === true, rest: raw.rest === true, restored: raw.restored === true } : null;
}

export const habitToRow = (h, userId) => ({ id: h.id, user_id: userId, name: h.name, days: h.days, position: h.position, start_date: h.startDate, end_date: h.endDate,
  start_time: h.startTime, end_time: h.endTime, event: h.event, area: h.area });
export const rowToHabit = row => normalizeHabit({ ...row, startDate: row.start_date, endDate: row.end_date, startTime: row.start_time, endTime: row.end_time });
export const checkToRow = (c, userId) => ({ habit_id: c.habitId, user_id: userId, log_date: c.date, done: c.done, skipped: c.skipped });
export const rowToCheck = row => normalizeCheck({ habitId: row.habit_id, date: row.log_date, done: row.done, skipped: row.skipped });
export const rowToStreakDay = row => normalizeStreakDay({ ...row, date: row.log_date });

export const isHabitOn = (habit, date) => (habit.days & (1 << parseLocalDate(date).getDay())) !== 0
  && (!habit.startDate || date >= habit.startDate) && (!habit.endDate || date <= habit.endDate);
export const isSkipped = (checks, habitId, date) => checks.some(c => c.skipped && c.habitId === habitId && c.date === date);
export const habitsOn = (habits, date, checks = []) =>
  habits.filter(h => isHabitOn(h, date) && !isSkipped(checks, h.id, date)).sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));

// O que o dia pede. Aulas e eventos não contam: acabam sozinhos.
export function dayGoals({ today, plan = [], habits = [], checks = [], glasses = 0, waterGoal = 8, foodLogged = false, run = null, steps = 0, stepGoal = null, useWater = true, useFood = true, useRun = true }) {
  const goals = [];
  const tasks = plan.filter(i => i.canToggle);
  const doneChecks = new Set(checks.filter(c => c.done && c.date === today).map(c => c.habitId));
  const todays = habitsOn(habits, today, checks).filter(h => !h.event);
  const group = (kind, total, done) => { if (total) goals.push({ kind, total, done: Math.min(done, total) }); };
  group("tasks", tasks.length, tasks.filter(t => t.done).length);
  group("habits", todays.length, todays.filter(h => doneChecks.has(h.id)).length);
  // Só nos dias em que há corrida marcada (ou já feita).
  if (useRun && run) group("run", 1, run.done ? 1 : 0);
  if (useWater) group("water", waterGoal, glasses);
  // Só com objetivo escolhido e se a pessoa quis que contasse.
  if (stepGoal) group("steps", stepGoal, steps);
  if (useFood) group("food", 1, foodLogged ? 1 : 0);
  return goals;
}

// A pontuação do dia: cada tarefa e cada hábito valem um; a água, a corrida, os passos e a comida também valem um cada.
export function dayScore(goals) {
  let done = 0;
  let total = 0;
  for (const g of goals) {
    const many = g.kind === "tasks" || g.kind === "habits";
    total += many ? g.total : 1;
    done += many ? g.done : g.done >= g.total ? 1 : 0;
  }
  const enough = Math.ceil((total * FLAME_PERCENT) / 100);
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0, need: Math.max(0, enough - done), lit: total > 0 && done >= enough };
}

export const isComplete = goals => dayScore(goals).lit;

// Dias entre a última chama e ontem em que nada foi pedido (nem houve registo): valem como descanso.
export function emptyDays(days, today, askedOn, limit = 60) {
  const byDate = new Map(days.map(d => [d.date, d]));
  const gap = [];
  for (let date = addDays(today, -1); gap.length < limit; date = addDays(date, -1)) {
    if (isLit(byDate.get(date))) return gap.filter(d => !askedOn(d));
    gap.push(date);
  }
  return [];
}

// Mudar os dias de um hábito que já vem de trás não mexe no passado: o antigo acaba ontem e começa outro hoje.
// Devolve null se não for preciso. As marcas de hoje em diante passam para o novo.
export function splitHabit(current, habit, checks, today, newId) {
  if (habit.days === current.days || habit.startDate !== current.startDate) return null;
  if ((current.startDate && current.startDate >= today) || (current.endDate && current.endDate < today)) return null;
  return {
    old: { ...current, name: habit.name, area: habit.area, endDate: addDays(today, -1) },
    next: { ...habit, id: newId, startDate: today },
    checks: checks.filter(c => c.habitId === current.id && c.date >= today).map(c => normalizeCheck({ ...c, habitId: newId })),
  };
}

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
