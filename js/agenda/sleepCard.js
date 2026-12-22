// sleepCard.js
// Cartão do sono no topo da Agenda: hora de deitar/acordar para a próxima
// manhã com aulas (ou dia sem aulas). Tudo com DOM/textContent.

import { state, onChange, getUserId } from "../state.js";
import { computeSleepPlan } from "./sleep.js";
import { openDialog } from "./settingsUI.js";
import { addDays, todayLocal } from "../utils.js";
import { icon } from "../icons.js";
import { lang, t, dayNames, monthNames } from "../i18n.js";

const REFRESH_MS = 5 * 60 * 1000;
// Abreviaturas fixas: o Intl devolve "terça" ou "ter." conforme o motor.
const WEEKDAYS = lang === "pt" ? ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"] : dayNames("short");
const MONTHS = lang === "pt" ? ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"] : monthNames("short");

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
  if (dateStr === today) return t("Hoje");
  if (dateStr === addDays(today, 1)) return t("Amanhã");
  return shortDate(dateStr);
}

function hhmm(iso) {
  const d = new Date(iso);
  return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}

// O cartão é descrito por um modelo (só texto); o DOM só é substituído quando
// o modelo muda, para não redesenhar a cada alteração do estado nem fazer o
// aria-live repetir o mesmo anúncio.
let shownKey = null;

function planHead(plan) {
  const bed = plan.bedtime + (plan.bedtimePassed ? ` ${t("(já passou)")}` : "");
  return {
    strong: `${dayLabel(plan.targetDate)} (${shortDate(plan.targetDate)})`,
    rest: t(": deita-te às {0} · acorda às {1}", bed, plan.wake),
  };
}

function buildModel() {
  const { settings, timetable } = state.agenda;
  const plan = computeSleepPlan({ now: new Date(), events: timetable.events, settings });
  const noTimetable = timetable.events.length === 0;

  // Com sessão mas sem horário ligado: explica que é preciso ligá-lo; o plano
  // dos dias sem aulas (se houver hora definida) fica como linha secundária.
  if (getUserId() && !settings.hasTimetable && noTimetable) {
    const model = { text: "Liga o horário da escola nas definições", button: true };
    if (plan.status === "ok") {
      const head = planHead(plan);
      model.secondary = t("Dia sem aulas — {0}{1}", head.strong, head.rest);
    }
    return model;
  }

  if (plan.status === "needs_free_day_bedtime") {
    // Sem conta nem horário não há nada a calcular: convida a entrar.
    if (!getUserId() && noTimetable) {
      return { text: "Entra na tua conta para importar o horário e ver a que horas te deitar.", button: false };
    }
    return { text: "Define a hora de deitar nos dias sem aulas", button: true };
  }

  return {
    head: planHead(plan),
    first: plan.firstEvent ? t("1.ª aula: {0} às {1}", plan.firstEvent.title, hhmm(plan.firstEvent.start)) : null,
  };
}

function definirButton() {
  const b = el("button", "secondary-button", "Definir");
  b.type = "button";
  b.addEventListener("click", openDialog);
  return b;
}

export function render() {
  if (!root) return;
  const model = buildModel();
  const key = JSON.stringify(model);
  if (key === shownKey) return;
  shownKey = key;

  if (model.text) {
    const nodes = [el("p", "sleep-text", model.text)];
    if (model.secondary) nodes.push(el("p", "sleep-first", model.secondary));
    if (model.button) nodes.push(definirButton());
    return root.replaceChildren(...nodes);
  }

  const head = el("p", "sleep-text");
  head.append(icon("moon"), el("strong", "", model.head.strong), model.head.rest);
  root.replaceChildren(head);
  if (model.first) root.append(el("p", "sleep-first", model.first));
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
