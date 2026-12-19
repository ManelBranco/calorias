// morningModel.js
// Prepara as notificações da manhã dos próximos dias. Puro, testável com node --test.
// O texto é feito aqui, no aparelho: o servidor só o entrega à hora marcada.

import { addDays, parseLocalDate, toLocalDateString } from "../utils.js";
import { computeSleepPlan } from "../agenda/sleep.js";
import { dayPlan } from "./todayModel.js";
import { habitsOn } from "./streakModel.js";

export const MORNING_DAYS = 10;
const WEEKDAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];
const euros = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export function normalizeMorning(raw) {
  const m = raw && typeof raw === "object" ? raw : {};
  return {
    on: m.on === true,
    mode: m.mode === "wake" ? "wake" : "fixed",
    time: typeof m.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(m.time) ? m.time : "08:00",
  };
}

function bodyFor(date, { events, entries, lists, listItems, habits, perDay, streak, today }) {
  const d = parseLocalDate(date);
  const plan = dayPlan({ now: d, events, entries, lists, listItems }); // meia-noite: nada acabou ainda
  const classes = plan.filter(i => i.source === "timetable" && i.time);
  const todo = plan.filter(i => i.source !== "timetable" && !i.done);
  const parts = [];
  if (classes.length) {
    const first = `${cut(classes[0].title, 50)} às ${classes[0].time}`;
    parts.push(classes.length === 1 ? first : `${first} e mais ${classes.length - 1} ${classes.length === 2 ? "aula" : "aulas"}`);
  }
  if (todo.length === 1) parts.push(`${cut(todo[0].title, 60)}${todo[0].time ? ` às ${todo[0].time}` : ""}`);
  else if (todo.length) parts.push(`${todo.length} coisas para fazer`);
  const n = habitsOn(habits, date).length;
  if (n) parts.push(n === 1 ? "1 hábito" : `${n} hábitos`);
  if (perDay > 0 && date.slice(0, 7) === today.slice(0, 7)) parts.push(`${euros.format(Math.floor(perDay))} para gastar`);
  // A sequência só é certa para o dia seguinte.
  if (streak > 1 && date <= addDays(today, 1)) parts.push(`chama de ${streak} dias`);
  if (!parts.length) return "Dia livre. O que queres fazer hoje?";
  const text = parts.join(", ");
  return cut(`${text.charAt(0).toUpperCase()}${text.slice(1)}.`, 280);
}

// [{ send_at (ISO), title, body }], só no futuro.
export function morningMessages({ now, morning, settings, events = [], entries = [], lists = [], listItems = [], habits = [], perDay = 0, streak = 0 }) {
  const today = toLocalDateString(now);
  const out = [];
  for (let i = 0; i < MORNING_DAYS; i++) {
    const date = addDays(today, i);
    const base = parseLocalDate(date);
    let time = morning.time;
    if (morning.mode === "wake") {
      const eve = new Date(base.getFullYear(), base.getMonth(), base.getDate() - 1, 12);
      const plan = computeSleepPlan({ now: eve, events, settings });
      if (plan.status === "ok") time = plan.wake;
    }
    const [h, m] = time.split(":").map(Number);
    const at = new Date(base.getFullYear(), base.getMonth(), base.getDate(), h, m);
    if (at <= now) continue;
    out.push({
      send_at: at.toISOString(),
      title: `Bom dia, ${WEEKDAYS[base.getDay()]}`,
      body: bodyFor(date, { events, entries, lists, listItems, habits, perDay, streak, today }),
    });
  }
  return out;
}
