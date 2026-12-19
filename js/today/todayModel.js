// todayModel.js
// Contas do ecrã Hoje: plano do dia, progresso, sequência e ano em dias.
// Puro (sem DOM nem estado), para ser testado com node --test.

import { addDays, toLocalDateString } from "../utils.js";

const pad = n => String(n).padStart(2, "0");
const hhmm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

// Aulas, tarefas, eventos e itens de lista de hoje, por hora (sem hora no fim).
// Uma aula ou evento fica feito sozinho quando acaba; uma tarefa só quando é marcada.
export function dayPlan({ now, events = [], entries = [], listItems = [], lists = [] }) {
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
      time: e.startTime, endTime: e.endTime, done: e.done || ended, canToggle: e.kind === "task",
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
export function activityByDay({ items = [], entries = [], transactions = [], refuels = [], carExpenses = [], weights = [], water = [] }, today) {
  const days = new Map();
  const add = (date, kind) => {
    const d = typeof date === "string" ? date.slice(0, 10) : "";
    if (!d || d > today) return;
    if (!days.has(d)) days.set(d, new Set());
    days.get(d).add(kind);
  };
  items.forEach(i => add(i.date, "comida"));
  entries.forEach(e => { if (e.done) add(e.date, "tarefas"); });
  transactions.forEach(t => add(t.date, "dinheiro"));
  refuels.forEach(r => add(r.date, "carro"));
  carExpenses.forEach(e => add(e.date, "carro"));
  weights.forEach(w => add(w.date, "peso"));
  water.forEach(w => { if (w.glasses > 0) add(w.date, "água"); });
  return days;
}

// Dias registados seguidos, com uma folga por cada 7 dias. Hoje ainda por registar não quebra.
export function streak(days, today) {
  let date = days.has(today) ? today : addDays(today, -1);
  let count = 0;
  let sinceRest = Infinity;
  for (;;) {
    if (days.has(date)) {
      count += 1;
      sinceRest += 1;
    } else {
      // Uma folga só vale se houver dias registados antes dela.
      if (count === 0 && date !== addDays(today, -1)) break;
      if (sinceRest < 6 || !days.has(addDays(date, -1))) break;
      sinceRest = 0;
    }
    date = addDays(date, -1);
  }
  return { count, loggedToday: days.has(today) };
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
