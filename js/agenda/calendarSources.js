// calendarSources.js
// Eventos do calendário vindos das listas (itens com dia/hora) e do carro.
// Módulo puro: os títulos levam texto do utilizador, que só entra
// em `title` (o FullCalendar escreve-o com textContent).
import { locale } from "../i18n.js";
import { addDays } from "../utils.js";
import { habitsOn } from "../today/streakModel.js";


const CATEGORY_LABELS = {
  seguro: "Seguro", iuc: "IUC", inspecao: "Inspeção", revisao: "Revisão", pneus: "Pneus",
  portagens: "Portagens", estacionamento: "Estacionamento", lavagem: "Lavagem",
  reparacao: "Reparação", outro: "Outro",
};

const liters = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, useGrouping: "always" });
const money = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR", useGrouping: "always" });

export function listItemEvents(listItems, lists) {
  const names = new Map((lists || []).map(l => [l.id, l.name]));
  return (listItems || []).flatMap(item => {
    if (!item.dueDate) return [];
    const text = `${names.get(item.listId) ?? "Lista"}: ${item.text}`;
    const base = {
      id: `li-${item.id}`,
      title: item.done ? `✓ ${text}` : text,
      classNames: ["li-event", ...(item.done ? ["li-done"] : [])],
      editable: false,
      extendedProps: { source: "listItem", itemId: item.id },
    };
    return [item.dueTime
      ? { ...base, start: `${item.dueDate}T${item.dueTime}` }
      : { ...base, start: item.dueDate, allDay: true }];
  });
}

// O que se repete todas as semanas com hora, em cada dia de start até end (exclusive).
export function habitEvents(habits, checks, start, end) {
  const timed = (habits || []).filter(h => h.startTime);
  const done = new Set((checks || []).filter(c => c.done).map(c => c.key));
  const out = [];
  if (!timed.length) return out;
  for (let date = start; date < end; date = addDays(date, 1)) {
    for (const h of habitsOn(timed, date, checks)) {
      const isDone = !h.event && done.has(`${h.id}|${date}`);
      out.push({
        id: `hb-${h.id}-${date}`,
        title: isDone ? `✓ ${h.name}` : h.name,
        start: `${date}T${h.startTime}`,
        ...(h.endTime ? { end: `${date}T${h.endTime}` } : {}),
        classNames: [h.event ? "entry-event" : "entry-task", ...(isDone ? ["entry-done"] : [])],
        editable: false,
        extendedProps: { source: "habit", id: h.id, date },
      });
    }
  }
  return out;
}

const REMINDER_TITLES = {
  inspecao: model => `Inspeção (${model})`,
  iuc: model => `IUC até fim do mês (${model})`,
  seguro: model => `Seguro (${model})`,
};

// Treinos do ginásio: os feitos e os que o plano marca. Sem hora, ou antes das 7h (o calendário só começa aí), ficam no topo do dia.
export function gymEvents({ logs = [], planned = [] } = {}) {
  const span = ({ date, time, min }) => {
    if (!time || time < "07:00") return { start: date, allDay: true };
    const end = new Date(`${date}T${time}:00`);
    end.setMinutes(end.getMinutes() + Math.max(15, min || 0));
    return { start: `${date}T${time}:00`, end, allDay: false };
  };
  return [
    ...logs.map(l => ({ ...span(l), editable: false, id: `gym-${l.id}`, title: `✓ ${l.name}`, classNames: ["gym-event", "is-done"], extendedProps: { source: "gym", id: l.id, done: true } })),
    ...planned.map(w => ({ ...span(w), editable: false, id: `gymplan-${w.id}-${w.date}`, title: w.name, classNames: ["gym-event"], extendedProps: { source: "gym", id: w.id, date: w.date, done: false } })),
  ];
}

// runs: corridas feitas; planned: as que o plano marca de hoje em diante. Os títulos já vêm escritos.
export function runEvents({ runs = [], planned = [] } = {}) {
  const base = { allDay: true, editable: false };
  return [
    ...runs.map(r => ({ ...base, id: `run-${r.id}`, title: `✓ ${r.title}`, start: r.date, classNames: ["run-event", "is-done"], extendedProps: { source: "run", id: r.id } })),
    ...planned.map(r => ({ ...base, id: `plan-${r.date}`, title: r.title, start: r.date, classNames: ["run-event"], extendedProps: { source: "run", id: null } })),
  ];
}

// reminders: [{ carId, kind, date }] já calculados; sem data ficam de fora.
export function carEvents({ cars, refuels, expenses } = {}, reminders = []) {
  const carIds = new Set((cars || []).map(c => c.id));
  const models = new Map((cars || []).map(c => [c.id, c.model]));
  const out = [];
  for (const r of refuels || []) {
    if (!carIds.has(r.carId)) continue;
    const base = {
      id: `rf-${r.id}`,
      title: `Abastecimento ${liters.format(r.liters)} L · ${money.format(r.total)}`,
      classNames: ["car-event", "car-refuel"],
      editable: false,
      extendedProps: { source: "car", kind: "refuel", id: r.id },
    };
    out.push(r.time ? { ...base, start: `${r.date}T${r.time}` } : { ...base, start: r.date, allDay: true });
  }
  for (const e of expenses || []) {
    if (!carIds.has(e.carId)) continue;
    out.push({
      id: `ex-${e.id}`,
      title: `${CATEGORY_LABELS[e.category] ?? "Outro"} · ${money.format(e.amount)}`,
      start: e.date,
      allDay: true,
      classNames: ["car-event", "car-expense"],
      editable: false,
      extendedProps: { source: "car", kind: "expense", id: e.id },
    });
  }
  for (const m of reminders) {
    if (!m.date || !carIds.has(m.carId) || !REMINDER_TITLES[m.kind]) continue;
    out.push({
      id: `rm-${m.carId}-${m.kind}`,
      title: REMINDER_TITLES[m.kind](models.get(m.carId)),
      start: m.date,
      allDay: true,
      classNames: ["car-event", "car-reminder"],
      editable: false,
      extendedProps: { source: "car", kind: m.kind, id: `${m.carId}-${m.kind}` },
    });
  }
  return out;
}
