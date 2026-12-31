// calendarUI.js
// Calendário interativo da Agenda (FullCalendar 6, bundle global por CDN).
// Fontes: horário da escola (só leitura) e tarefas/eventos do utilizador.
// Títulos vindos do feed ou do utilizador só entram como texto (FullCalendar
// escreve-os com textContent; o painel da aula também).

import { state, onChange } from "../state.js";
import { updateEntry, toggleListItem, setCalendarLayer } from "./agendaState.js";
import { listItemEvents, carEvents, runEvents, gymEvents, habitEvents } from "./calendarSources.js";
import { carReminders } from "../car/carCalc.js";
import { openRefuelModal, openExpenseModal } from "../car/carModals.js";
import { openEntryModal, isTopmostDialog, anyDialogOpen, trapFocus } from "./entryModal.js";
import { upcomingRuns } from "../run/runState.js";
import { plannedBetween } from "../gym/gymState.js";
import { openLogged, openPlanned } from "../gym/gymUI.js";
import { openLog } from "../run/runModals.js";
import { km, KIND_LABELS } from "../run/runFormat.js";
import { showToast, toLocalDateString, todayLocal } from "../utils.js";
import { FRESH_MS, getLastTimetableResult, onTimetableResult } from "./timetable.js";
import { locale, lang, t } from "../i18n.js";

// O calendário só traz o português; o inglês vem de série e o espanhol vai aqui.
const ES = { code: "es", week: { dow: 1, doy: 4 }, buttonText: { prev: "Ant", next: "Sig", today: "Hoy", year: "Año", month: "Mes", week: "Semana", day: "Día", list: "Agenda" }, weekText: "Sm", allDayText: "Todo el día", moreLinkText: "más", noEventsText: "No hay eventos" };
const CAL_LOCALE = { pt: "pt", en: "en-gb", es: ES }[lang];

const $ = selector => document.querySelector(selector);
const SMALL_SCREEN = window.matchMedia("(max-width: 599px)");
const HOUR_MS = 60 * 60 * 1000;

const TYPE_LABELS = {
  aula: "Aula",
  exame: "Exame",
  avaliacao: "Avaliação",
  por_inscrever: "Por inscrever",
  outro: "Outro",
};

let calendar = null;
let lastSmall = SMALL_SCREEN.matches;
let classInfoLastFocused = null;
// Fontes com que o calendário foi desenhado: só volta a pedir os eventos se
// as tarefas/eventos ou o horário mudarem (não a cada tecla no Perfil).
let shownEntries = null;
let shownTimetable = null;
let shownListItems = null;
let shownLists = null;
let shownLayers = null;
let shownCar = null;
let shownRun = null;
let shownWorkouts = null;
let shownLogs = null;
let shownGym = null;
let shownHabits = null;
let shownChecks = null;

const pad = n => String(n).padStart(2, "0");
const toHHMM = date => `${pad(date.getHours())}:${pad(date.getMinutes())}`;
const weekViewName = () => (SMALL_SCREEN.matches ? "timeGridThreeDay" : "timeGridWeek");
const headerToolbar = () => ({ left: "prev,next today", center: "title", right: `${weekViewName()},dayGridMonth` });

// ---------- Fontes de eventos ----------

function timetableEvents() {
  return state.agenda.timetable.events.flatMap((t, index) => {
    const start = new Date(t.start);
    if (typeof t.title !== "string" || Number.isNaN(start.getTime())) return [];
    if (t.allDay === true) {
      return [{
        id: `tt-${t.uid ?? index}-${index}`,
        title: t.location ? `${t.title} · ${t.location}` : t.title,
        allDay: true,
        start: t.start,
        end: t.end || null,
        classNames: ["tt-event", "tt-outro"],
        editable: false,
        extendedProps: { source: "timetable", tt: { ...t, type: "outro" } },
      }];
    }
    const parsedEnd = t.end ? new Date(t.end) : null;
    // Sem fim (ou fim inválido): 1 h no ecrã.
    const end = parsedEnd && parsedEnd > start ? parsedEnd : new Date(start.getTime() + HOUR_MS);
    const type = Object.hasOwn(TYPE_LABELS, t.type) ? t.type : "outro";
    return [{
      id: `tt-${t.uid ?? index}-${index}`,
      title: t.location ? `${t.title} · ${t.location}` : t.title,
      start,
      end,
      classNames: ["tt-event", `tt-${type}`],
      editable: false,
      extendedProps: { source: "timetable", tt: { ...t, type } },
    }];
  });
}

function entryEvents() {
  return state.agenda.entries.map(e => {
    const done = e.kind === "task" && e.done;
    const base = {
      id: e.id,
      title: done ? `✓ ${e.title}` : e.title,
      classNames: [`entry-${e.kind}`, ...(done ? ["entry-done"] : [])],
      extendedProps: { source: "entry" },
    };
    // Tarefa sem hora: dia inteiro (não se estica por vários dias).
    if (!e.startTime) return { ...base, start: e.date, allDay: true, durationEditable: false };
    // Tarefa só com início: fica sem fim (o ecrã usa defaultTimedEventDuration = 30 min).
    return { ...base, start: `${e.date}T${e.startTime}`, ...(e.endTime ? { end: `${e.date}T${e.endTime}` } : {}) };
  });
}

function listEvents() {
  return listItemEvents(state.agenda.listItems, state.agenda.lists);
}

function carCalendarEvents() {
  const { cars, refuels, expenses } = state.car;
  const today = todayLocal();
  const reminders = cars.flatMap(car => carReminders(
    car,
    refuels.filter(r => r.carId === car.id),
    expenses.filter(e => e.carId === car.id),
    today,
  ).map(r => ({ carId: car.id, kind: r.kind, date: r.date })));
  return carEvents({ cars, refuels, expenses }, reminders);
}

function runCalendarEvents() {
  const title = (kind, distance) => `${t(KIND_LABELS[kind] ?? "Corrida")} · ${km(distance)} km`;
  return runEvents({
    runs: state.run.runs.map(r => ({ id: r.id, date: r.date, title: title(r.walk ? "walk" : "", r.km) })),
    planned: upcomingRuns().map(r => ({ date: r.date, title: title(r.kind, r.km) })),
  });
}

function handleRunClick(id) {
  const run = state.run.runs.find(r => r.id === id);
  if (run) openLog({ run });
  else document.querySelector(".bottom-nav [data-view='runView']")?.click();
}

// ---------- Arrastar / redimensionar ----------

function handleMove(info) {
  const ev = info.event;
  const entry = state.agenda.entries.find(e => e.id === ev.id);
  if (!entry || !ev.start) return info.revert();
  const date = toLocalDateString(ev.start);
  let patch;
  if (ev.allDay) {
    if (entry.kind === "event") {
      info.revert();
      return showToast("Um evento precisa de hora de início e de fim.");
    }
    patch = { date, startTime: null, endTime: null };
  } else {
    const startTime = toHHMM(ev.start);
    let endTime = null;
    if (ev.end) {
      if (toLocalDateString(ev.end) !== date) {
        info.revert();
        return showToast("A entrada tem de começar e acabar no mesmo dia.");
      }
      endTime = toHHMM(ev.end);
    }
    patch = { date, startTime, endTime };
  }
  try {
    updateEntry(entry.id, patch);
  } catch {
    info.revert();
    showToast("Não foi possível mudar a entrada.");
  }
}

// ---------- Painel só de leitura da aula ----------

function formatWhen(start, end) {
  const date = start.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" });
  return `${date}, ${toHHMM(start)}–${toHHMM(end)}`;
}

function handleClassInfoKeydown(event) {
  const backdrop = $("#classInfoModal");
  if (!isTopmostDialog(backdrop)) return;
  if (event.key === "Escape") return closeClassInfo();
  if (event.key === "Tab") trapFocus(event, backdrop.querySelector(".modal"));
}

function openClassInfo(ev) {
  if (anyDialogOpen()) return;
  const tt = ev.extendedProps.tt;
  classInfoLastFocused = document.activeElement;
  $("#classInfoType").textContent = TYPE_LABELS[tt.type];
  $("#classInfoTitle").textContent = tt.title;
  $("#classInfoRoom").textContent = tt.location || "—";
  $("#classInfoWhen").textContent = formatWhen(ev.start, ev.end ?? new Date(ev.start.getTime() + HOUR_MS));
  const modal = $("#classInfoModal");
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.addEventListener("keydown", handleClassInfoKeydown);
  $("#closeClassInfoButton").focus();
}

function closeClassInfo() {
  document.removeEventListener("keydown", handleClassInfoKeydown);
  const modal = $("#classInfoModal");
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  if (classInfoLastFocused && typeof classInfoLastFocused.focus === "function") classInfoLastFocused.focus();
}

// ---------- Cliques em listas e carro ----------

function handleListItemClick(itemId) {
  const updated = toggleListItem(itemId);
  if (!updated) return;
  showToast(updated.done ? "Marcado como feito" : "Desmarcado", {
    actionLabel: "Anular",
    onAction: () => toggleListItem(itemId),
  });
}

function handleCarClick({ kind, id }) {
  if (kind === "refuel") {
    const refuel = state.car.refuels.find(r => r.id === id);
    if (refuel) openRefuelModal({ refuel });
  } else if (kind === "expense") {
    const expense = state.car.expenses.find(e => e.id === id);
    if (expense) openExpenseModal({ expense });
  } else {
    document.querySelector("[data-view='carView']")?.click();
  }
}

// ---------- Camadas ----------

function syncLayerChips() {
  document.querySelectorAll("#calendarLayers [data-layer]").forEach(btn => {
    btn.setAttribute("aria-pressed", String(!!state.agenda.layers[btn.dataset.layer]));
  });
}

// ---------- Calendário ----------

function createCalendar() {
  const { Calendar } = window.FullCalendar;
  lastSmall = SMALL_SCREEN.matches;
  calendar = new Calendar($("#agendaCalendar"), {
    locale: CAL_LOCALE,
    firstDay: 1,
    initialView: weekViewName(),
    views: {
      timeGridThreeDay: { type: "timeGrid", duration: { days: 3 }, buttonText: t("Semana") },
    },
    headerToolbar: headerToolbar(),
    nowIndicator: true,
    slotMinTime: "07:00",
    slotMaxTime: "24:00",
    height: "auto",
    editable: false,
    defaultTimedEventDuration: "00:30",
    eventSources: [
      { id: "timetable", events: (_info, success) => success(state.agenda.layers.timetable ? timetableEvents() : []), editable: false },
      { id: "entries", events: (_info, success) => success(state.agenda.layers.entries ? entryEvents() : []), editable: true },
      { id: "listItems", events: (_info, success) => success(state.agenda.layers.lists ? listEvents() : []), editable: false },
      { id: "car", events: (_info, success) => success(state.agenda.layers.car ? carCalendarEvents() : []), editable: false },
      { id: "habits", events: (info, success) => success(state.agenda.layers.habits ? habitEvents(state.habits, state.habitChecks, toLocalDateString(info.start), toLocalDateString(info.end)) : []), editable: false },
      { id: "run", events: (_info, success) => success(state.agenda.layers.run ? runCalendarEvents() : []), editable: false },
      { id: "gym", events: (info, success) => success(state.agenda.layers.gym ? gymEvents({ logs: state.gym.logs, planned: plannedBetween(toLocalDateString(info.start), toLocalDateString(info.end)) }) : []), editable: false },
    ],
    dateClick: info => {
      const date = toLocalDateString(info.date);
      openEntryModal(info.allDay ? { date } : { date, startTime: toHHMM(info.date) });
    },
    eventClick: info => {
      info.jsEvent.preventDefault();
      const props = info.event.extendedProps;
      if (props.source === "timetable") return openClassInfo(info.event);
      if (props.source === "listItem") return handleListItemClick(props.itemId);
      if (props.source === "run") return handleRunClick(props.id);
      if (props.source === "gym") return props.done ? openLogged(props.id) : openPlanned(props.id, props.date);
      if (props.source === "habit") return openEntryModal({ habit: { id: props.id }, date: props.date });
      if (props.source === "car") return handleCarClick(props);
      const entry = state.agenda.entries.find(e => e.id === info.event.id);
      if (entry) openEntryModal({ entry });
    },
    eventDrop: handleMove,
    eventResize: handleMove,
    windowResize: handleScreenChange,
  });
  calendar.render();
}

// Muda Semana ↔ 3 dias quando o ecrã passa os 600 px.
function handleScreenChange() {
  const small = SMALL_SCREEN.matches;
  if (!calendar || small === lastSmall) return;
  lastSmall = small;
  calendar.setOption("headerToolbar", headerToolbar());
  const type = calendar.view.type;
  if (type === "timeGridWeek" || type === "timeGridThreeDay") calendar.changeView(weekViewName());
}

function rememberShown() {
  shownEntries = state.agenda.entries;
  shownTimetable = state.agenda.timetable;
  shownListItems = state.agenda.listItems;
  shownLists = state.agenda.lists;
  shownLayers = state.agenda.layers;
  shownCar = state.car;
  shownRun = state.run;
  shownWorkouts = state.gym.workouts;
  shownLogs = state.gym.logs;
  shownGym = state.agenda.settings.gymDays;
  shownHabits = state.habits;
  shownChecks = state.habitChecks;
}

const agendaVisible = () => !!$("#agendaView")?.classList.contains("active");

// Com a Agenda escondida o pedido fica para quando voltar a ser mostrada.
function refreshEvents() {
  const { entries, timetable, listItems, lists, layers } = state.agenda;
  const { car } = state;
  if (!calendar || (entries === shownEntries && timetable === shownTimetable
    && listItems === shownListItems && lists === shownLists && layers === shownLayers && car === shownCar
    && state.gym.workouts === shownWorkouts && state.gym.logs === shownLogs
    && state.run === shownRun && state.agenda.settings.gymDays === shownGym
    && state.habits === shownHabits && state.habitChecks === shownChecks)) return;
  if (!agendaVisible()) return;
  rememberShown();
  calendar.refetchEvents();
}

// "Horário de dd/mm hh:mm" quando a cópia local tem mais de 1 hora ou o
// último pedido automático/forçado falhou. Escondido sem horário guardado.
export function renderTimetableNote() {
  const note = $("#timetableNote");
  if (!note) return;
  const { events, fetchedAt } = state.agenda.timetable;
  const stamp = fetchedAt ? new Date(fetchedAt) : null;
  const valid = stamp && !Number.isNaN(stamp.getTime());
  const failed = ["error", "offline"].includes(getLastTimetableResult());
  const show = events.length > 0 && valid && (failed || Date.now() - stamp.getTime() > FRESH_MS);
  const text = show
    ? `Horário de ${pad(stamp.getDate())}/${pad(stamp.getMonth() + 1)} ${toHHMM(stamp)}`
    : "";
  if (note.textContent !== text) note.textContent = text;
  note.hidden = !show;
}

// Chamado quando o separador Agenda fica visível: cria o calendário na
// primeira vez (o FullCalendar precisa de dimensões) e depois só o reajusta.
export function showCalendar() {
  if (!window.FullCalendar) {
    showToast("Não foi possível carregar o calendário. Verifica a ligação.");
    return;
  }
  renderTimetableNote();
  if (!calendar) {
    createCalendar();
    rememberShown();
    return;
  }
  // O ecrã pode ter mudado de tamanho enquanto o separador estava escondido.
  handleScreenChange();
  calendar.updateSize();
  refreshEvents();
}

export function init() {
  $("#addEntryButton").addEventListener("click", () => openEntryModal({ date: todayLocal() }));
  $("#closeClassInfoButton").addEventListener("click", closeClassInfo);
  $("#classInfoModal").addEventListener("click", event => {
    if (event.target.id === "classInfoModal") closeClassInfo();
  });
  // Também o windowResize do FullCalendar; lastSmall evita trocar duas vezes.
  SMALL_SCREEN.addEventListener("change", handleScreenChange);
  document.querySelectorAll("#calendarLayers [data-layer]").forEach(btn => {
    btn.addEventListener("click", () => setCalendarLayer(btn.dataset.layer, btn.getAttribute("aria-pressed") !== "true"));
  });
  syncLayerChips();
  onChange(() => {
    syncLayerChips();
    refreshEvents();
    renderTimetableNote();
  });
  onTimetableResult(renderTimetableNote);
  renderTimetableNote();
}
