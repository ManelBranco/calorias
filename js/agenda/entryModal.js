// entryModal.js
// Formulário de tarefa/evento da Agenda (criar, editar, marcar feita, apagar).

import { state, batch } from "../state.js";
import { addEntry, addEntries, updateEntry, removeEntry, removeEntries, restoreEntries } from "./agendaState.js";
import { saveHabit, removeHabit, skipHabit, endHabit, toggleHabit } from "../today/habitsState.js";
import { fillAreaSelect } from "../today/areaSelect.js";
import { showToast, todayLocal, addDays, parseLocalDate } from "../utils.js";

const $ = selector => document.querySelector(selector);
const TITLE_MAX = 200;
const MAX_REPEAT = 92; // dias seguidos criados de uma vez
const WEEKLY_TITLE_MAX = 60; // o que se repete todas as semanas é um hábito com hora

let editingId = null;
let occurrence = null; // { habit, date }: um dia de uma coisa que se repete todas as semanas
let editHabit = () => {};
export const onEditHabit = fn => { editHabit = fn; };
let currentKind = "task";
let lastFocused = null;

// Só o diálogo que está por cima reage ao teclado (Escape, Tab).
export function isTopmostDialog(backdrop) {
  const open = Array.from(document.querySelectorAll(".modal-backdrop.open"));
  return open.length > 0 && open[open.length - 1] === backdrop;
}

export const anyDialogOpen = () => document.querySelector(".modal-backdrop.open") !== null;

// Prende o foco dentro do diálogo (Tab / Shift+Tab).
export function trapFocus(event, container) {
  const focusable = Array.from(container.querySelectorAll("input, select, textarea, button"))
    .filter(el => !el.disabled && el.offsetParent !== null);
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function setKind(kind) {
  currentKind = kind === "event" ? "event" : "task";
  document.querySelectorAll("#entryKindToggle [data-kind]").forEach(btn => {
    const active = btn.dataset.kind === currentKind;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-checked", String(active));
  });
  showFields();
}

const isWeekly = () => !editingId && !occurrence && $("#entryWeeklyInput").checked;

function showFields() {
  const isEvent = currentKind === "event";
  const creating = !editingId && !occurrence;
  const weekly = isWeekly();
  $("#entryStartHint").hidden = isEvent || weekly;
  $("#entryEndHint").hidden = isEvent;
  $("#entryDoneRow").hidden = isEvent || weekly;
  $("#entryUntilRow").hidden = !creating || weekly;
  $("#entryWeeklyRow").hidden = !creating;
  $("#entryDaysField").hidden = !weekly;
  $("#entryNotesRow").hidden = weekly;
  $("#entryKindNote").textContent = isEvent ? "Passa sozinho. Não conta para a chama." : "Marcas quando fizeres. Conta para a chama.";
}

const weekDays = () => [...document.querySelectorAll('#entryDays [aria-pressed="true"]')].reduce((m, b) => m | (1 << Number(b.dataset.day)), 0);
function setWeekDays(days) {
  document.querySelectorAll("#entryDays button").forEach(b => b.setAttribute("aria-pressed", String((days & (1 << Number(b.dataset.day))) !== 0)));
}

function setError(message, field) {
  $("#entryError").textContent = message || "";
  document.querySelectorAll("#entryForm [aria-invalid]").forEach(el => el.removeAttribute("aria-invalid"));
  if (field) {
    field.setAttribute("aria-invalid", "true");
    field.focus();
  }
}

// Lê e valida o formulário. Devolve os dados da entrada ou null (com o erro já mostrado).
function readForm() {
  const titleInput = $("#entryTitleInput");
  const dateInput = $("#entryDateInput");
  const startInput = $("#entryStartInput");
  const endInput = $("#entryEndInput");
  const title = titleInput.value.trim();
  const date = dateInput.value;
  const startTime = startInput.value || null;
  const endTime = endInput.value || null;

  if (title.length < 1 || title.length > TITLE_MAX) {
    setError(`O título tem de ter entre 1 e ${TITLE_MAX} caracteres.`, titleInput);
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    setError("Escolhe a data.", dateInput);
    return null;
  }
  if (currentKind === "event" && !startTime) {
    setError("Um evento precisa de hora de início.", startInput);
    return null;
  }
  if (currentKind === "event" && !endTime) {
    setError("Um evento precisa de hora de fim.", endInput);
    return null;
  }
  if (endTime && !startTime) {
    setError("Indica também a hora de início.", startInput);
    return null;
  }
  if (startTime && endTime && endTime <= startTime) {
    setError("A hora de fim tem de ser depois da hora de início.", endInput);
    return null;
  }
  const weekly = isWeekly();
  if (weekly && !startTime) {
    setError("Para repetir todas as semanas falta a hora de início.", startInput);
    return null;
  }
  if (weekly && !weekDays()) {
    setError("Escolhe pelo menos um dia.");
    return null;
  }
  if (weekly && title.length > WEEKLY_TITLE_MAX) {
    setError(`Para repetir, o título tem de ter até ${WEEKLY_TITLE_MAX} caracteres.`, titleInput);
    return null;
  }
  const until = editingId || occurrence || weekly ? "" : $("#entryUntilInput").value;
  if (until && until < date) {
    setError("A data de fim tem de ser depois da data de início.", $("#entryUntilInput"));
    return null;
  }
  if (until && until > addDays(date, MAX_REPEAT - 1)) {
    setError(`No máximo ${MAX_REPEAT} dias seguidos.`, $("#entryUntilInput"));
    return null;
  }
  return {
    until: until || null,
    weekly,
    area: $("#entryAreaSelect").value || null,
    kind: currentKind,
    title,
    date,
    startTime,
    endTime: startTime ? endTime : null,
    notes: $("#entryNotesInput").value,
    done: currentKind === "task" && $("#entryDoneInput").checked,
  };
}

function handleSubmit(event) {
  event.preventDefault();
  const form = readForm();
  if (!form) return;
  const { until, weekly, ...data } = form;
  if (weekly) return saveWeekly(data);
  if (occurrence) return saveOccurrence(data);
  let created = [];
  try {
    if (editingId) updateEntry(editingId, data);
    else if (until && until > data.date) {
      const copies = [];
      for (let date = data.date; date <= until; date = addDays(date, 1)) copies.push({ ...data, date, done: data.done && date === data.date });
      created = addEntries(copies);
    } else addEntry(data);
  } catch {
    setError("Não foi possível guardar. Confirma os dados.");
    return;
  }
  closeEntryModal();
  if (created.length) {
    showToast(`Guardado em ${created.length} dias.`, {
      actionLabel: "Anular",
      onAction: () => removeEntries(created.map(e => e.id)),
    });
    return;
  }
  showToast(data.kind === "event" ? "Evento guardado." : "Tarefa guardada.");
}

function saveWeekly({ title, date, startTime, endTime, area, kind }) {
  let habit;
  try {
    habit = saveHabit({ name: title, days: weekDays(), startDate: date, startTime, endTime, event: kind === "event", area });
  } catch {
    return setError("Já tens 20 hábitos. Apaga um para juntares outro.");
  }
  closeEntryModal();
  return showToast("Guardado em todas as semanas.", { actionLabel: "Anular", onAction: () => removeHabit(habit.id) });
}

// Mudar um dia só mexe nesse dia: sai da repetição e fica como entrada normal.
function saveOccurrence(data) {
  const { habit, date } = occurrence;
  const wasDone = isHabitDone(habit, date);
  const same = data.title === habit.name && data.date === date && data.startTime === habit.startTime && data.endTime === habit.endTime
    && (data.kind === "event") === habit.event && data.area === habit.area && !data.notes.trim();
  if (same) {
    if (data.kind === "task" && data.done !== wasDone) toggleHabit(habit.id, date);
    return closeEntryModal();
  }
  let entry;
  let undo;
  try {
    batch(() => {
      entry = addEntry({ ...data, done: data.done && data.date <= todayLocal() });
      undo = skipHabit(habit.id, date);
    });
  } catch {
    return setError("Não foi possível guardar. Confirma os dados.");
  }
  closeEntryModal();
  return showToast("Mudado só neste dia.", { actionLabel: "Anular", onAction: () => batch(() => { removeEntry(entry.id); undo(); }) });
}

const isHabitDone = (habit, date) => state.habitChecks.some(c => c.habitId === habit.id && c.date === date && c.done);

function handleDelete() {
  if (occurrence) {
    const undo = skipHabit(occurrence.habit.id, occurrence.date);
    closeEntryModal();
    return showToast("Tirado só neste dia.", { actionLabel: "Anular", onAction: undo });
  }
  if (!editingId) return;
  const removed = removeEntry(editingId);
  closeEntryModal();
  if (!removed) return;
  showToast(removed.kind === "event" ? "Evento apagado." : "Tarefa apagada.", {
    actionLabel: "Anular",
    onAction: () => restoreEntries([removed]),
  });
}

// Cópias iguais nos dias seguintes (criadas com um intervalo de datas).
function laterCopies(entry) {
  return state.agenda.entries.filter(e => e.date > entry.date && e.kind === entry.kind && e.title === entry.title
    && e.startTime === entry.startTime && e.endTime === entry.endTime);
}

function handleDeleteSeries() {
  if (occurrence) {
    // O que já passou fica.
    const today = todayLocal();
    const undo = endHabit(occurrence.habit.id, occurrence.date > today ? occurrence.date : today);
    closeEntryModal();
    return showToast("Já não se repete.", { actionLabel: "Anular", onAction: undo });
  }
  const entry = state.agenda.entries.find(e => e.id === editingId);
  if (!entry) return;
  const removed = removeEntries([entry, ...laterCopies(entry)].map(e => e.id));
  closeEntryModal();
  showToast(`Apagado em ${removed.length} dias.`, { actionLabel: "Anular", onAction: () => restoreEntries(removed) });
}

function handleKeydown(event) {
  const backdrop = $("#entryModal");
  if (!isTopmostDialog(backdrop)) return;
  if (event.key === "Escape") return closeEntryModal();
  if (event.key === "Tab") trapFocus(event, backdrop.querySelector(".modal"));
}

// Abre o formulário: com `entry` edita; com `habit` mexe num dia do que se repete; sem nada cria.
// moveTo: o dia novo já escrito, para marcar para outro dia.
export function openEntryModal({ entry, habit, date, startTime, kind, area, moveTo } = {}) {
  // Nunca dois diálogos abertos ao mesmo tempo (ex.: o do alimento).
  if (anyDialogOpen()) return;
  const repeated = habit ? state.habits.find(h => h.id === habit.id) : null;
  if (habit && !repeated) return;
  const current = repeated
    ? { kind: repeated.event ? "event" : "task", title: repeated.name, date, startTime: repeated.startTime, endTime: repeated.endTime, area: repeated.area, done: isHabitDone(repeated, date) }
    : entry ? state.agenda.entries.find(e => e.id === entry.id) || entry : null;
  lastFocused = document.activeElement;
  editingId = current && !repeated ? current.id : null;
  occurrence = repeated ? { habit: repeated, date } : null;

  $("#entryForm").reset();
  setError("");
  setKind(current ? current.kind : kind);
  $("#entryModalTitle").textContent = current
    ? (current.kind === "event" ? "Editar evento" : "Editar tarefa")
    : "Nova entrada";
  $("#entryTitleInput").value = current?.title ?? "";
  $("#entryDateInput").value = moveTo ?? current?.date ?? date ?? todayLocal();
  $("#entryStartInput").value = current?.startTime ?? startTime ?? "";
  $("#entryEndInput").value = current?.endTime ?? "";
  $("#entryNotesInput").value = current?.notes ?? "";
  $("#entryDoneInput").checked = !!current?.done;
  $("#deleteEntryButton").hidden = !current;
  $("#deleteEntryButton").textContent = repeated ? "Tirar só este dia" : "Apagar";
  $("#deleteSeriesButton").hidden = !repeated && (!current || laterCopies(current).length === 0);
  $("#deleteSeriesButton").textContent = repeated ? "Apagar daqui para a frente" : "Apagar esta e as seguintes";
  $("#entryWeekNote").hidden = !repeated;
  setWeekDays(1 << parseLocalDate($("#entryDateInput").value).getDay());
  fillAreaSelect($("#entryAreaSelect"), current ? current.area : area, $("#entryTitleInput"));
  showFields();

  const modal = $("#entryModal");
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.addEventListener("keydown", handleKeydown);
  $(moveTo ? "#entryDateInput" : "#entryTitleInput").focus();
}

export function closeEntryModal() {
  document.removeEventListener("keydown", handleKeydown);
  const modal = $("#entryModal");
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  editingId = null;
  occurrence = null;
  if (lastFocused && typeof lastFocused.focus === "function") lastFocused.focus();
}

export function init() {
  $("#entryForm").addEventListener("submit", handleSubmit);
  $("#closeEntryModalButton").addEventListener("click", closeEntryModal);
  $("#deleteEntryButton").addEventListener("click", handleDelete);
  $("#deleteSeriesButton").addEventListener("click", handleDeleteSeries);
  $("#entryWeeklyInput").addEventListener("change", () => { showFields(); setError(""); });
  // Enquanto só há um dia escolhido, ele acompanha a data.
  $("#entryDateInput").addEventListener("change", e => {
    const days = weekDays();
    if (e.target.value && (days & (days - 1)) === 0) setWeekDays(1 << parseLocalDate(e.target.value).getDay());
  });
  $("#entryDays").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (b) b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true"));
  });
  $("#entryEditWeekly").addEventListener("click", () => {
    const habit = occurrence?.habit;
    closeEntryModal();
    if (habit) editHabit(habit);
  });
  $("#entryModal").addEventListener("click", event => {
    if (event.target.id === "entryModal") closeEntryModal();
  });
  document.querySelectorAll("#entryKindToggle [data-kind]").forEach(btn =>
    btn.addEventListener("click", () => {
      setKind(btn.dataset.kind);
      setError("");
    })
  );
}
