// morningModel.js
// Prepara as notificações da manhã dos próximos dias. Puro, testável com node --test.
// O texto é feito aqui, no aparelho: o servidor só o entrega à hora marcada.

import { addDays, parseLocalDate, toLocalDateString } from "../utils.js";
import { computeSleepPlan } from "../agenda/sleep.js";
import { dayPlan } from "./todayModel.js";
import { habitsOn } from "./streakModel.js";
import { locale, lang, t, dayNames } from "../i18n.js";

export const MORNING_DAYS = 10;
const WEEKDAYS = lang === "pt" ? ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"] : dayNames();
const euros = new Intl.NumberFormat(locale, { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const kms = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export function normalizeMorning(raw) {
  const m = raw && typeof raw === "object" ? raw : {};
  return {
    on: m.on === true,
    mode: m.mode === "wake" ? "wake" : "fixed",
    time: typeof m.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(m.time) ? m.time : "08:00",
  };
}

function bodyFor(date, { events, entries, lists, listItems, habits, checks, runs, gym, perDay, streak, today }) {
  const d = parseLocalDate(date);
  const plan = dayPlan({ now: d, events, entries, lists, listItems, habits: habits.filter(h => h.event), checks }); // meia-noite: nada acabou ainda
  const classes = plan.filter(i => i.source === "timetable" && i.time);
  const todo = plan.filter(i => i.source !== "timetable" && !i.done);
  const parts = [];
  if (classes.length) {
    const first = t("{0} às {1}", cut(classes[0].title, 50), classes[0].time);
    parts.push(classes.length === 1 ? first : classes.length === 2 ? t("{0} e mais 1 aula", first) : t("{0} e mais {1} aulas", first, classes.length - 1));
  }
  if (todo.length === 1) parts.push(todo[0].time ? t("{0} às {1}", cut(todo[0].title, 60), todo[0].time) : cut(todo[0].title, 60));
  else if (todo.length) parts.push(t("{0} coisas para fazer", todo.length));
  const run = runs.find(r => r.date === date);
  if (run) parts.push(t(run.kind === "walk" ? "caminhada de {0} km" : "corrida de {0} km", kms.format(run.km)));
  const workout = gym.find(w => w.date === date);
  if (workout) parts.push(t("treino de ginásio: {0}", workout.name));
  const n = habitsOn(habits, date, checks).filter(h => !h.event).length;
  if (n) parts.push(n === 1 ? t("1 hábito") : t("{0} hábitos", n));
  if (perDay > 0 && date.slice(0, 7) === today.slice(0, 7)) parts.push(t("{0} para gastar", euros.format(Math.floor(perDay))));
  // A sequência só é certa para o dia seguinte.
  if (streak > 1 && date <= addDays(today, 1)) parts.push(t("chama de {0} dias", streak));
  if (!parts.length) return t("Dia livre. O que queres fazer hoje?");
  const text = parts.join(", ");
  return cut(`${text.charAt(0).toUpperCase()}${text.slice(1)}.`, 280);
}

// [{ send_at (ISO), title, body }], só no futuro.
export function morningMessages({ now, morning, settings, events = [], entries = [], lists = [], listItems = [], habits = [], checks = [], runs = [], gym = [], perDay = 0, streak = 0 }) {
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
      title: t("Bom dia, {0}", WEEKDAYS[base.getDay()]),
      body: bodyFor(date, { events, entries, lists, listItems, habits, checks, runs, gym, perDay, streak, today }),
    });
  }
  return out;
}
