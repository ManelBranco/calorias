// todayModel.js
// Contas do ecrã Hoje: plano do dia, progresso, sequência e ano em dias.
// Puro (sem DOM nem estado), para ser testado com node --test.

import { addDays, toLocalDateString } from "../utils.js";
import { habitsOn } from "./streakModel.js";

const pad = n => String(n).padStart(2, "0");
const hhmm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

// Aulas, tarefas, eventos e itens de lista de hoje, por hora (sem hora no fim).
// Uma aula ou evento fica feito sozinho quando acaba; uma tarefa só quando é marcada.
export function dayPlan({ now, events = [], entries = [], listItems = [], lists = [], runs = [], gym = [], habits = [], checks = [] }) {
  const today = toLocalDateString(now);
  const clock = hhmm(now);
  const items = [];

  for (const e of events) {
    const allDay = e.allDay === true;
    const start = new Date(e.start);
    const date = allDay ? String(e.start).slice(0, 10) : toLocalDateString(start);
    if (date !== today || (!allDay && isNaN(start))) continue;
    // Sem fim (ou fim inválido): 1 h, como no calendário.
    const parsedEnd = new Date(e.end ?? NaN);
    const end = parsedEnd > start ? parsedEnd : new Date(start.getTime() + 60 * 60000);
    const over = !allDay && end <= now;
    items.push({
      key: `t-${e.uid ?? e.id ?? `${e.start}-${e.title}`}`, source: "timetable", id: null,
      title: String(e.title ?? "Evento"), detail: typeof e.location === "string" ? e.location : "",
      time: allDay ? null : hhmm(start), endTime: !allDay && toLocalDateString(end) === today ? hhmm(end) : null,
      done: over, canToggle: false,
    });
  }
  for (const e of entries) {
    if (e.date !== today) continue;
    const ended = e.kind === "event" && !!e.endTime && e.endTime <= clock;
    items.push({
      key: `e-${e.id}`, source: "entry", id: e.id, title: e.title, detail: "",
      time: e.startTime, endTime: e.endTime, done: e.done || ended, canToggle: e.kind === "task", area: e.area ?? null,
    });
  }
  // Só os hábitos com hora: os outros têm o seu próprio cartão.
  for (const h of habitsOn(habits, today, checks)) {
    if (!h.startTime) continue;
    items.push({
      key: `h-${h.id}`, source: "habit", id: h.id, title: h.name, detail: "", time: h.startTime, endTime: h.endTime, area: h.area,
      done: h.event ? h.endTime <= clock : checks.some(c => c.done && c.habitId === h.id && c.date === today), canToggle: !h.event,
    });
  }
  const names = new Map(lists.map(l => [l.id, l.name]));
  for (const i of listItems) {
    if (i.dueDate !== today) continue;
    items.push({
      key: `l-${i.id}`, source: "list", id: i.id, title: i.text, detail: names.get(i.listId) ?? "",
      time: i.dueTime, endTime: null, done: i.done, canToggle: true,
    });
  }
  // Corridas do plano: não se marcam aqui, ficam feitas quando a corrida é registada.
  for (const r of runs) {
    if (r.date !== today) continue;
    items.push({ key: `r-${r.id ?? r.kind}`, source: "run", id: null, title: r.title, detail: r.detail, time: null, endTime: null, done: r.done === true, canToggle: false });
  }
  // Treinos do ginásio: ficam feitos quando o treino é guardado.
  for (const g of gym) {
    if (g.date !== today) continue;
    items.push({ key: `g-${g.id}`, source: "gym", id: g.id, title: g.title, detail: g.detail ?? "", time: g.time ?? null, endTime: null, done: g.done === true, canToggle: false });
  }
  return items.sort((a, b) => (a.time ?? "99").localeCompare(b.time ?? "99") || a.title.localeCompare(b.title));
}

export function progress(items) {
  const done = items.filter(i => i.done).length;
  return { done, total: items.length, share: items.length ? done / items.length : 0 };
}

// O que está a acontecer agora ou, se nada, o próximo com hora; senão, o primeiro por fazer.
export function nextUp(items, now) {
  const clock = hhmm(now);
  const open = items.filter(i => !i.done);
  const current = open.find(i => i.time && i.time <= clock && i.endTime && i.endTime > clock);
  if (current) return { item: current, state: "now" };
  const next = open.find(i => i.time && i.time > clock);
  if (next) return { item: next, state: "next" };
  return open.length ? { item: open[0], state: "open" } : null;
}

// Dia -> o que foi registado nesse dia ("comida", "dinheiro", ...). Dias futuros não contam.
export function activityByDay({ items = [], entries = [], transactions = [], refuels = [], carExpenses = [], weights = [], water = [], steps = [], stepGoal = null, runs = [], logs = [], checks = [] }, today) {
  const days = new Map();
  const add = (date, kind) => {
    const d = typeof date === "string" ? date.slice(0, 10) : "";
    if (!d || d > today) return;
    if (!days.has(d)) days.set(d, new Set());
    days.get(d).add(kind);
  };
  items.forEach(i => add(i.date, "comida"));
  entries.forEach(e => { if (e.done) add(e.date, "tarefas"); });
  checks.forEach(c => { if (c.done) add(c.date, "hábitos"); });
  transactions.forEach(t => add(t.date, "dinheiro"));
  refuels.forEach(r => add(r.date, "carro"));
  carExpenses.forEach(e => add(e.date, "carro"));
  runs.forEach(r => add(r.date, "corrida"));
  logs.forEach(l => add(l.date, "treino"));
  weights.forEach(w => add(w.date, "peso"));
  water.forEach(w => { if (w.glasses > 0) add(w.date, "água"); });
  // Os passos podem chegar sozinhos todos os dias: só contam os dias com o objetivo cumprido.
  if (stepGoal) steps.forEach(d => { if (d.steps >= stepGoal) add(d.date, "passos"); });
  return days;
}

// Uma linha por mês, uma casa por dia. level: 0 vazio, 1–3 conforme o que foi registado; null no futuro.
export function yearRows(days, today) {
  const year = Number(today.slice(0, 4));
  return Array.from({ length: 12 }, (_, m) => {
    const length = new Date(year, m + 1, 0).getDate();
    return Array.from({ length }, (_, d) => {
      const date = `${year}-${pad(m + 1)}-${pad(d + 1)}`;
      return { date, level: date > today ? null : Math.min(3, days.get(date)?.size ?? 0) };
    });
  });
}
