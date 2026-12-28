// entryModal.js
// Formulário de tarefa/evento da Agenda (criar, editar, marcar feita, apagar).

import { state } from "../state.js";
import { addEntry, addEntries, updateEntry, removeEntry, removeEntries, restoreEntries } from "./agendaState.js";
import { showToast, todayLocal, addDays } from "../utils.js";

const $ = selector => document.querySelector(selector);
const TITLE_MAX = 200;
const MAX_REPEAT = 92; // dias seguidos criados de uma vez

let editingId = null;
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
  const isEvent = currentKind === "event";
  $("#entryStartHint").hidden = isEvent;
  $("#entryEndHint").hidden = isEvent;
  $("#entryDoneRow").hidden = isEvent;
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
  const until = editingId ? "" : $("#entryUntilInput").value;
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
  const { until, ...data } = form;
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

function handleDelete() {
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

// Abre o formulário: com `entry` edita; sem ela cria (data/hora/tipo opcionais).
export function openEntryModal({ entry, date, startTime, kind } = {}) {
  // Nunca dois diálogos abertos ao mesmo tempo (ex.: o do alimento).
  if (anyDialogOpen()) return;
  const current = entry ? state.agenda.entries.find(e => e.id === entry.id) || entry : null;
  lastFocused = document.activeElement;
  editingId = current ? current.id : null;

  $("#entryForm").reset();
  setError("");
  setKind(current ? current.kind : kind);
  $("#entryModalTitle").textContent = current
    ? (current.kind === "event" ? "Editar evento" : "Editar tarefa")
    : "Nova entrada";
  $("#entryTitleInput").value = current?.title ?? "";
  $("#entryDateInput").value = current?.date ?? date ?? todayLocal();
  $("#entryStartInput").value = current?.startTime ?? startTime ?? "";
  $("#entryEndInput").value = current?.endTime ?? "";
  $("#entryNotesInput").value = current?.notes ?? "";
  $("#entryDoneInput").checked = !!current?.done;
  $("#deleteEntryButton").hidden = !current;
  $("#entryUntilRow").hidden = !!current;
  $("#deleteSeriesButton").hidden = !current || laterCopies(current).length === 0;

  const modal = $("#entryModal");
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.addEventListener("keydown", handleKeydown);
  $("#entryTitleInput").focus();
}

export function closeEntryModal() {
  document.removeEventListener("keydown", handleKeydown);
  const modal = $("#entryModal");
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  editingId = null;
  if (lastFocused && typeof lastFocused.focus === "function") lastFocused.focus();
}

export function init() {
  $("#entryForm").addEventListener("submit", handleSubmit);
  $("#closeEntryModalButton").addEventListener("click", closeEntryModal);
  $("#deleteEntryButton").addEventListener("click", handleDelete);
  $("#deleteSeriesButton").addEventListener("click", handleDeleteSeries);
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
