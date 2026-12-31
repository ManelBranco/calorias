// runPlan.js
// Contas do plano de corrida. Puro (sem DOM nem estado), testável com node --test.
//
// Nada disto é guardado: as semanas saem sempre do plano e das corridas feitas.
// Corrigir ou apagar uma corrida acerta o plano sozinho, em qualquer aparelho.

import { addDays, parseLocalDate } from "../utils.js";
import { byDate, NO_GYM } from "./runModel.js";

const GROW = 1.1;          // nenhuma corrida passa 10% da mais longa dos últimos 30 dias
const RECENT_DAYS = 30;
const RESTART_KM = 3;      // depois de 30 dias parado
const WEEKLY = 0.99;       // estimativa nossa: 1% mais rápido por semana
const LONG_DONE = 0.9;     // a longa conta a partir de 90% da distância
const GOAL_DONE = 0.98;    // o relógio pode medir um pouco menos no dia do objetivo
const LIMIT = 400;
export const MAX_WEEKS = 30;

const down = x => Math.floor(x * 10 + 1e-6) / 10;
const half = x => Math.max(1, Math.round(x * 2) / 2);
const round5 = x => Math.round(x / 5) * 5;
const weekday = date => (parseLocalDate(date).getDay() + 6) % 7; // 0 = segunda
export const mondayOf = date => addDays(date, -weekday(date));

// Tempo previsto noutra distância (fórmula de Riegel).
export const predict = (time, from, to) => time * (to / from) ** 1.06;
const nowAtGoal = plan => predict(plan.nowMin, plan.nowKm, plan.goalKm);

export function alreadyThere(plan) {
  return plan.goalKm <= plan.nowKm && (!plan.targetMin || plan.targetMin >= nowAtGoal(plan));
}

// Corridas de uma semana, da primeira para a última. A longa (ou a do objetivo) é sempre a última.
export function sessionsFor({ long, light, goal }, n, perWeek, timed) {
  const upTo = km => Math.min(long, km);
  if (goal) { // semana final leve: só corridas curtas antes do dia
    return [...Array.from({ length: Math.min(perWeek, 3) - 1 }, () => ({ kind: "easy", km: upTo(half(long * 0.3)) })), { kind: "goal", km: long }];
  }
  const easy = { kind: "easy", km: upTo(half(long * 0.6)) };
  const mid = timed && n >= 3 && !light && long >= 3
    ? { kind: "tempo", km: upTo(Math.max(3, half(long * 0.6))) }
    : { kind: "easy", km: upTo(half(long * 0.5)) };
  const last = { kind: "long", km: long };
  return perWeek === 2 ? [timed ? mid : easy, last] : perWeek === 3 ? [easy, mid, last] : [easy, mid, { ...easy }, last];
}

// Escolhe os dias: foge ao dia de pernas e ao seguinte, separa as corridas e deixa a longa para o fim de semana.
export function pickDays(gym, count, from = 0) {
  let top = null;
  for (let mask = 0; mask < 128; mask++) {
    const days = [0, 1, 2, 3, 4, 5, 6].filter(i => mask >> i & 1);
    if (days.length !== count || days[0] < from) continue;
    let score = days.at(-1) >= 5 ? 3 : 0;
    for (const i of days) {
      if (gym[i] === "l") score -= 40;
      if (gym[(i + 6) % 7] === "l") score -= 18;
      if (gym[i] === "g") score -= 1;
      if (days.includes((i + 1) % 7)) score -= i === 6 ? 2 : 5;
    }
    if (!top || score > top.score) top = { days, score };
  }
  return top.days;
}

const meetsGoal = (plan, run) => run.km >= plan.goalKm * GOAL_DONE
  && (!plan.targetMin || (run.secs / run.km) * plan.goalKm <= plan.targetMin * 60);

// Liga as corridas feitas às da semana: a longa pela distância, as outras pelo dia mais próximo.
function matchRuns(slots, runs, eased) {
  const last = slots.at(-1);
  const extra = [];
  for (const run of runs) {
    const open = slots.filter(s => !s.run && s !== last);
    const needed = last.km * (last.kind === "goal" ? GOAL_DONE : LONG_DONE);
    let slot = null;
    if (!last.run && run.km >= needed) slot = last;
    // Depois de uma dor ligeira a app pediu menos 20%: a longa fica feita, mas a semana repete-se.
    else if (!last.run && !open.length && eased.has(run.id) && last.kind === "long" && run.km >= needed * 0.8) slot = last;
    else {
      const gap = s => Math.abs(parseLocalDate(s.date) - parseLocalDate(run.date));
      slot = open.sort((a, b) => gap(a) - gap(b))[0] ?? null;
    }
    if (slot) {
      slot.run = run;
      slot.date = run.date;
    } else extra.push(run);
  }
  return extra;
}

// O que falhou esta semana: a longa passa para hoje ou amanhã; as outras só se não houver nada perto.
function reschedule(slots, today, sunday, ranToday) {
  const last = slots.at(-1);
  for (const slot of slots) {
    if (slot.run || slot.date >= today) continue;
    const near = slots.some(s => s !== slot && !s.run && (s.date === today || s.date === addDays(today, 1)));
    const target = ranToday ? addDays(today, 1) : today;
    if (target <= sunday && (slot === last || (!near && !ranToday))) Object.assign(slot, { date: target, moved: true });
    else slot.missed = true;
  }
}

// Todas as semanas do plano, das passadas às que faltam. runs: todas as corridas da pessoa.
export function planWeeks(plan, runs = [], today = plan.startDate, gym = NO_GYM) {
  const timed = !!plan.targetMin;
  const { goalKm } = plan;
  const paceWeeks = timed && plan.targetMin < nowAtGoal(plan) ? Math.ceil(Math.log(nowAtGoal(plan) / plan.targetMin) / -Math.log(WEEKLY)) : 0;
  const minWeeks = Math.max(3, paceWeeks);
  const peak = timed ? Math.max(goalKm, Math.min(goalKm * 1.3, goalKm + 4)) : goalKm;
  const startKm = plan.nowKm >= goalKm ? Math.max(goalKm, down(Math.min(plan.nowKm, peak))) : down(plan.nowKm);

  const mine = runs.filter(r => r.planId === plan.id && r.date >= plan.startDate).sort(byDate);
  const eased = new Set(mine.filter((r, i) => i > 0 && mine[i - 1].pain === "bit" && !mine[i - 1].walk).map(r => r.id));
  const done = mine.filter(r => !r.walk);
  const history = [{ date: plan.startDate, km: startKm }];
  const first = mondayOf(plan.startDate);
  const weeks = [];
  let n = 0;               // semanas já ganhas
  let repeat = null;       // distância da semana a repetir
  let hardUsed = false;    // "Difícil" só repete uma vez

  while (weeks.length < LIMIT) {
    const index = weeks.length;
    const monday = addDays(first, index * 7);
    const sunday = addDays(monday, 6);
    const oldest = addDays(monday, -RECENT_DAYS);
    const best = history.reduce((m, h) => (h.date >= oldest ? Math.max(m, h.km) : m), 0);
    const base = best || Math.min(RESTART_KM, startKm);
    const cap = !best || index === 0 ? base : down(base * GROW);

    const week = { index, monday, light: false, goal: false, repeated: repeat !== null };
    const mayRepeat = !hardUsed;
    if (best >= goalKm && n >= minWeeks) {
      week.goal = true;
      week.long = goalKm;
    } else if (repeat === null && (n + 1) % 4 === 0) {
      week.light = true;
      week.long = down(base * 0.8);
    } else {
      week.long = Math.min(peak, cap, repeat ?? Infinity);
      week.goal = !timed && week.long >= goalKm && n + 1 >= minWeeks;
    }

    week.hardRepeats = mayRepeat && !week.light && !week.goal;

    // A meio da semana só entram as corridas que cabem com um dia de intervalo.
    // Se já correu no dia em que cria o plano, a primeira fica para o dia seguinte.
    const ranBefore = runs.some(r => r.date === plan.startDate && r.planId !== plan.id);
    const from = index === 0 ? Math.min(6, weekday(plan.startDate) + (ranBefore ? 1 : 0)) : 0;
    const list = sessionsFor(week, n, plan.perWeek, timed).slice(-Math.min(plan.perWeek, Math.ceil((7 - from) / 2)));
    const days = pickDays(gym, list.length, from);
    week.sessions = list.map((s, i) => ({ ...s, date: addDays(monday, days[i]), run: null, missed: false, moved: false }));

    const own = done.filter(r => r.date >= monday && r.date <= sunday);
    week.extra = matchRuns(week.sessions, own, eased);
    week.past = sunday < today;
    week.current = !week.past && monday <= today;
    if (week.past) week.sessions.forEach(s => { s.missed = !s.run; });
    else if (week.current) reschedule(week.sessions, today, sunday, mine.some(r => r.date === today));
    weeks.push(week);

    // Uma corrida maior do que o plano guarda-se, mas não o faz subir mais depressa.
    own.forEach(r => history.push({ date: r.date, km: Math.min(week.long, r.km) }));
    const last = week.sessions.at(-1);
    const assumed = !week.past && !last.run;
    if (assumed) history.push({ date: last.date, km: week.long });
    const winner = own.find(r => meetsGoal(plan, r));
    if (winner || (week.goal && last.run)) {
      week.finish = { run: winner ?? last.run, reached: !!winner };
      break;
    }
    if (week.goal && assumed) break;

    const full = assumed || (!!last.run && last.run.km >= week.long * LONG_DONE);
    const hard = own.some(r => r.effort === "hard");
    if (!full && !week.light) repeat = week.long;
    else if (hard && !week.light && !hardUsed) {
      repeat = week.long;
      hardUsed = true;
    } else {
      n += 1;
      repeat = null;
      hardUsed = false;
    }
  }
  return { weeks, paceWeeks, nowAtGoal: nowAtGoal(plan) };
}

// Tudo o que o ecrã precisa sobre o plano, hoje.
export function planState(plan, runs, today, gym = NO_GYM) {
  const { weeks, nowAtGoal: atGoal } = planWeeks(plan, runs, today, gym);
  const finish = weeks.at(-1).finish ?? null;
  const at = finish ? weeks.length - 1 : Math.max(0, weeks.findIndex(w => !w.past));
  const week = weeks[at];
  const isOpen = s => !s.run && !s.missed;
  const next = finish ? null : week.sessions.find(isOpen) ?? weeks[at + 1]?.sessions.find(isOpen) ?? null;
  const doneNow = week.sessions.filter(s => s.run).length;
  return {
    plan, weeks, week, at, finish, next, nowAtGoal: atGoal,
    share: finish ? 1 : (at + doneNow / week.sessions.length) / weeks.length,
    endDate: finish ? finish.run.date : weeks.at(-1).sessions.at(-1).date,
  };
}

// Corridas marcadas de hoje em diante, para a Agenda, o Hoje e o aviso da manhã.
export const plannedRuns = (state, today) => (!state || state.finish ? [] : state.weeks.flatMap(w =>
  w.sessions.filter(s => !s.run && !s.missed && s.date >= today).map(({ kind, km, date, moved }) => ({ kind, km, date, moved }))));

// As mesmas, com a primeira ajustada à última corrida: com dor, é a caminhar em todo o lado.
export function adaptedRuns(state, runs, today) {
  const [first, ...rest] = plannedRuns(state, today);
  return first ? [adapt(first, runs), ...rest] : [];
}

// Antes de guardar: quantas semanas são e, se forem demais, por onde começar.
export function previewPlan(plan, gym = NO_GYM, runs = []) {
  if (alreadyThere(plan)) return { reached: true, weeks: 0 };
  const { weeks, paceWeeks, nowAtGoal: atGoal } = planWeeks(plan, runs, plan.startDate, gym);
  const out = { weeks: weeks.length, endDate: weeks.at(-1).sessions.at(-1).date, nowAtGoal: atGoal, byPace: paceWeeks >= weeks.length - 1, tooLong: weeks.length > MAX_WEEKS };
  if (out.tooLong) {
    const far = planWeeks({ ...plan, targetMin: null, goalKm: 42.2 }).weeks.slice(0, 15).reduce((m, w) => Math.max(m, w.long), plan.nowKm);
    if (far < plan.goalKm) out.firstKm = Math.floor(far);
    else out.firstMin = Math.ceil(atGoal * WEEKLY ** 14);
  }
  return out;
}

// O que fazer com a próxima corrida, tendo em conta a última e como estão as pernas hoje.
export function adapt(next, runs, legs = "ok") {
  if (!next) return null;
  const last = [...runs].sort(byDate).at(-1);
  if (legs === "pain") return { ...next, kind: "walk", km: 2.5, why: "painNow" };
  if (last?.pain === "pain" || (last?.walk && last.pain === "bit")) return { ...next, kind: "walk", km: 2.5, why: "painBefore" };
  const calm = next.kind === "tempo" ? "easy" : next.kind;
  if (last?.pain === "bit") return { ...next, kind: next.kind === "goal" ? "goal" : "easy", km: next.kind === "goal" ? next.km : half(next.km * 0.8), why: "shorter" };
  if (legs === "tired") return { ...next, kind: calm, why: "tired" };
  if (last?.pain === "sore") return { ...next, kind: calm, why: "sore" };
  return { ...next, why: null };
}

// ---------- Ritmos (segundos por km) ----------

const paceMin = plan => plan.paceMin ?? plan.nowMin;
export const easyPace = (plan, minutes = paceMin(plan)) => round5((minutes * 60 / plan.nowKm) * 1.08);
export const targetPace = plan => (plan.targetMin ? (plan.targetMin * 60) / plan.goalKm : null);
// Um pouco mais rápido do que hoje farias o objetivo, sem passar o tempo pedido.
export const tempoPace = plan => round5(Math.max(targetPace(plan), (predict(paceMin(plan), plan.nowKm, plan.goalKm) * 60 * 0.97) / plan.goalKm));

// Usa a segunda melhor das últimas 6 corridas de 3 km ou mais, para um dia bom não enganar.
export function betterTime(plan, runs) {
  const times = runs.filter(r => !r.walk && r.km >= 3).sort(byDate).slice(-6)
    .map(r => predict(r.secs / 60, r.km, plan.nowKm)).sort((a, b) => a - b);
  return times.length > 1 && times[1] < paceMin(plan) * 0.985 ? Math.round(times[1] * 2) / 2 : null;
}

// Ponto de partida de um plano novo: a corrida mais longa dos últimos 30 dias.
export function startingPoint(runs, today) {
  const recent = runs.filter(r => !r.walk && r.km >= 1 && r.km <= 42.2 && r.date >= addDays(today, -RECENT_DAYS));
  return recent.sort((a, b) => b.km - a.km || a.secs - b.secs)[0] ?? null;
}

export const clashes = (gym, dates) => dates.map(weekday).some(i => gym[i] === "l" || gym[(i + 6) % 7] === "l");
