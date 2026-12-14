// sleepCard.js
// Cartão do sono no topo da Agenda: hora de deitar/acordar para a próxima
// manhã com aulas (ou dia sem aulas). Tudo com DOM/textContent.

import { state, onChange, getUserId } from "../state.js";
import { computeSleepPlan } from "./sleep.js";
import { openDialog } from "./settingsUI.js";
import { addDays, todayLocal } from "../utils.js";

const REFRESH_MS = 5 * 60 * 1000;
// Abreviaturas fixas: o Intl devolve "terça" ou "ter." conforme o motor.
const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

let root = null;
let timer = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// "ter, 27 out" (sem os pontos finais das abreviaturas)
function shortDate(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return `${WEEKDAYS[date.getDay()]}, ${d} ${MONTHS[m - 1]}`;
}

// A data alvo pode ser hoje (antes das 04:00) ou amanhã.
function dayLabel(dateStr) {
  const today = todayLocal();
  if (dateStr === today) return "Hoje";
  if (dateStr === addDays(today, 1)) return "Amanhã";
  return shortDate(dateStr);
}

function hhmm(iso) {
  const d = new Date(iso);
  return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}

function message(text, withButton) {
  const p = el("p", "sleep-text", text);
  root.replaceChildren(p);
  if (withButton) {
    const b = el("button", "secondary-button", "Definir");
    b.type = "button";
    b.addEventListener("click", openDialog);
    root.append(b);
  }
}

export function render() {
  if (!root) return;
  const { settings, timetable } = state.agenda;
  const plan = computeSleepPlan({ now: new Date(), events: timetable.events, settings });

  if (plan.status === "needs_free_day_bedtime") {
    // Sem conta nem horário não há nada a calcular: convida a entrar.
    if (!getUserId() && timetable.events.length === 0) {
      return message("Entra na tua conta para importar o horário e ver a que horas te deitar.", false);
    }
    return message("Define a hora de deitar nos dias sem aulas", true);
  }

  const bed = plan.bedtime + (plan.bedtimePassed ? " (já passou)" : "");
  const head = el("p", "sleep-text");
  head.append(
    "😴 ",
    el("strong", "", `${dayLabel(plan.targetDate)} (${shortDate(plan.targetDate)})`),
    `: deita-te às ${bed} · acorda às ${plan.wake}`,
  );
  root.replaceChildren(head);
  if (plan.firstEvent) {
    root.append(el("p", "sleep-first", `1.ª aula: ${plan.firstEvent.title} às ${hhmm(plan.firstEvent.start)}`));
  }
}

// Recalcula de 5 em 5 min enquanto a Agenda está visível.
export function setVisible(visible) {
  clearInterval(timer);
  timer = null;
  if (!visible) return;
  render();
  timer = setInterval(render, REFRESH_MS);
}

export function init() {
  root = document.querySelector("#sleepCard");
  onChange(render);
  render();
}
