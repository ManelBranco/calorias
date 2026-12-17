// settingsUI.js
// Diálogo "Definições da Agenda": ligação ao horário e definições do sono.

import { state, onChange, syncUserId, SETTINGS_LIMITS } from "../state.js";
import { updateSettings } from "./agendaState.js";
import { refreshTimetable, saveTimetableUrl, removeTimetableUrl, isValidTimetableUrl, normalizeFeedUrl } from "./timetable.js";
import { showToast } from "../utils.js";

const $ = selector => document.querySelector(selector);
let lastFocused = null;
let replacing = false;

const pad = n => String(n).padStart(2, "0");
const formatDuration = minutes => `${Math.floor(minutes / 60)}:${pad(minutes % 60)} h`;

function formatStamp(iso) {
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function setInvalid(input, invalid) {
  if (invalid) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
}

function fillSleepOptions() {
  const { min, max, step } = SETTINGS_LIMITS.sleepMinutes;
  const select = $("#sleepMinutesSelect");
  const options = [];
  for (let m = min; m <= max; m += step) options.push(new Option(formatDuration(m), String(m)));
  select.replaceChildren(...options);
}

const IOS_HINT_KEY = "prumo-ios-hint-dismissed";

function shouldShowIosHint() {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const installed = navigator.standalone === true || window.matchMedia?.("(display-mode: standalone)").matches;
  let dismissed = false;
  try { dismissed = localStorage.getItem(IOS_HINT_KEY) === "1"; } catch { /* sem armazenamento */ }
  return ios && !installed && !dismissed;
}

function renderSettings() {
  $("#iosInstallHint").hidden = !shouldShowIosHint();
  const { settings, timetable } = state.agenda;
  $("#sleepMinutesSelect").value = String(settings.sleepMinutes);
  // Não mexe num campo que o utilizador está a escrever.
  if (document.activeElement !== $("#prepMinutesInput")) $("#prepMinutesInput").value = String(settings.prepMinutes);
  if (document.activeElement !== $("#freeBedtimeInput")) $("#freeBedtimeInput").value = settings.freeDayBedtime ?? "";

  const loggedIn = !!syncUserId();
  $("#timetableNeedsLogin").hidden = loggedIn;
  $("#timetableLinked").hidden = !loggedIn || !settings.hasTimetable || replacing;
  $("#timetableForm").hidden = !loggedIn || (settings.hasTimetable && !replacing);
  $("#refreshTimetableButton").hidden = !loggedIn || !settings.hasTimetable;
  $("#timetableUpdated").textContent = timetable.fetchedAt
    ? `Última atualização: ${formatStamp(timetable.fetchedAt)}`
    : "";
}

function toastForResult(result, prefix = "") {
  const { fetchedAt } = state.agenda.timetable;
  if (result === "updated") return showToast("Horário atualizado.");
  if (result === "no_timetable") return showToast("Ainda não ligaste o horário.");
  if (result === "rate_limited") return showToast("Tenta de novo daqui a pouco.");
  const base = `${prefix}Não foi possível atualizar o horário.`;
  showToast(fetchedAt ? `${base} A mostrar o de ${formatStamp(fetchedAt)}.` : `${base} Ainda não há horário guardado.`);
}

async function handleRefresh() {
  const button = $("#refreshTimetableButton");
  button.disabled = true;
  try {
    const result = navigator.onLine === false ? "offline" : await refreshTimetable({ force: true });
    toastForResult(result);
  } finally {
    button.disabled = false;
  }
}

async function handleSaveUrl(event) {
  event.preventDefault();
  const input = $("#timetableUrlInput");
  if (!isValidTimetableUrl(input.value)) {
    setInvalid(input, true);
    $("#timetableError").textContent = normalizeFeedUrl(input.value)
      ? "Este link não é de um calendário público na internet."
      : "O link tem de ser um link de calendário iCal (começa por https:// ou webcal://).";
    return;
  }
  setInvalid(input, false);
  $("#timetableError").textContent = "";
  const submit = $("#saveTimetableButton");
  submit.disabled = true;
  try {
    const result = await saveTimetableUrl(input.value);
    replacing = false;
    if (result === "updated") showToast("Horário ligado.");
    else if (result === "no_timetable") showToast("Link guardado, mas o horário ainda não foi encontrado.");
    else if (result === "cached") showToast("Link guardado.");
    else toastForResult(result, "Link guardado. ");
  } catch {
    $("#timetableError").textContent = "Não foi possível guardar o link. Confirma-o e tenta de novo.";
  } finally {
    input.value = "";
    submit.disabled = false;
    renderSettings();
  }
}

async function handleRemove() {
  if (!window.confirm("Remover o horário ligado?")) return;
  try {
    await removeTimetableUrl();
    replacing = false;
    showToast("Horário removido.");
  } catch {
    showToast("Não foi possível remover o horário agora.");
  }
  renderSettings();
}

function handleSleepChange() {
  updateSettings({ sleepMinutes: Number($("#sleepMinutesSelect").value) });
}

function handlePrepChange() {
  const input = $("#prepMinutesInput");
  const { min, max } = SETTINGS_LIMITS.prepMinutes;
  const value = Number(input.value);
  const valid = input.value.trim() !== "" && Number.isInteger(value) && value >= min && value <= max;
  setInvalid(input, !valid);
  if (valid) updateSettings({ prepMinutes: value });
}

function handleBedtimeChange() {
  const input = $("#freeBedtimeInput");
  // O campo de hora vazio significa "sem hora" (null); um valor incompleto é inválido.
  const invalid = input.value === "" && input.validity.badInput;
  setInvalid(input, invalid);
  if (!invalid) updateSettings({ freeDayBedtime: input.value || null });
}

function handleKeydown(event) {
  if (event.key === "Escape") return closeDialog();
  if (event.key !== "Tab") return;
  const focusable = Array.from($("#agendaSettingsModal .modal").querySelectorAll("input, select, button"))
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

export function openDialog() {
  lastFocused = document.activeElement;
  replacing = false;
  renderSettings();
  const modal = $("#agendaSettingsModal");
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.addEventListener("keydown", handleKeydown);
  $("#closeAgendaSettingsButton").focus();
}

export function closeDialog() {
  document.removeEventListener("keydown", handleKeydown);
  const modal = $("#agendaSettingsModal");
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  $("#timetableUrlInput").value = "";
  if (lastFocused && typeof lastFocused.focus === "function") lastFocused.focus();
}

export function init() {
  fillSleepOptions();
  $("#agendaSettingsButton").addEventListener("click", openDialog);
  $("#closeAgendaSettingsButton").addEventListener("click", closeDialog);
  $("#agendaSettingsModal").addEventListener("click", event => {
    if (event.target.id === "agendaSettingsModal") closeDialog();
  });
  $("#timetableForm").addEventListener("submit", handleSaveUrl);
  $("#replaceTimetableButton").addEventListener("click", () => {
    replacing = true;
    renderSettings();
    $("#timetableUrlInput").focus();
  });
  $("#dismissIosHintButton").addEventListener("click", () => {
    try { localStorage.setItem(IOS_HINT_KEY, "1"); } catch { /* sem armazenamento */ }
    renderSettings();
    $("#closeAgendaSettingsButton").focus();
  });
  $("#removeTimetableButton").addEventListener("click", handleRemove);
  $("#refreshTimetableButton").addEventListener("click", handleRefresh);
  $("#sleepMinutesSelect").addEventListener("change", handleSleepChange);
  $("#prepMinutesInput").addEventListener("change", handlePrepChange);
  $("#freeBedtimeInput").addEventListener("change", handleBedtimeChange);
  onChange(() => {
    if ($("#agendaSettingsModal").classList.contains("open")) renderSettings();
  });
  renderSettings();
}
