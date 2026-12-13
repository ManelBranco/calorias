// entryModal.js
// Formulário de tarefa/evento da Agenda (criar, editar, marcar feita, apagar).

import { state } from "../state.js";
import { addEntry, updateEntry, removeEntry, restoreEntries } from "./agendaState.js";
import { showToast, todayLocal } from "../utils.js";

const $ = selector => document.querySelector(selector);
const TITLE_MAX = 200;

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
  return {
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
  const data = readForm();
  if (!data) return;
  try {
    if (editingId) updateEntry(editingId, data);
    else addEntry(data);
  } catch {
    setError("Não foi possível guardar. Confirma os dados.");
    return;
  }
  closeEntryModal();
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
