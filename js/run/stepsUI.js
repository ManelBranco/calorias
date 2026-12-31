// stepsUI.js
// Cartão dos passos na Corrida e as suas janelas: escrever, objetivo e envio pelo telemóvel.
// Tudo com DOM/textContent. As contas estão em stepsModel.js.

import { state, onChange, syncUserId } from "../state.js";
import { createDialog } from "../car/dialogs.js";
import { updateSettings } from "../agenda/agendaState.js";
import { el } from "../money/moneyFormat.js";
import { numberFormatter, showToast, todayLocal } from "../utils.js";
import { t, locale } from "../i18n.js";
import { createStepCode, deleteStepCode, stepCodeStatus, STEPS_ADDRESS } from "../supabase/dataService.js";
import { MAX_STEPS, GOAL, appLink, normalizeStepGoal, parseSteps, stepsOn, stepWeek } from "./stepsModel.js";
import { setSteps, refreshSteps } from "./stepsState.js";
import { DAY_LONG, DAY_SHORT, dayIndex, shortDate } from "./runFormat.js";

const $ = selector => document.querySelector(selector);
const fmt = n => numberFormatter.format(n);
const text = (selector, value) => { $(selector).textContent = value; };
const visible = () => $("#runView").classList.contains("active");

let dayDialog, goalDialog, phoneDialog;

// ---------- Cartão ----------

function bar({ date, steps, share, reached }, today) {
  const b = el("button", `${reached ? "is-reached" : ""}${date === today ? " is-today" : ""}`.trim());
  b.type = "button";
  b.dataset.key = `steps-${date}`;
  const column = el("span", "steps-column");
  const fill = el("i");
  fill.style.height = `${Math.round(share * 100)}%`;
  column.append(fill);
  const day = dayIndex(date);
  // Os dias já vêm na língua certa.
  const name = el("span", "", DAY_SHORT[day]);
  name.translate = false;
  b.append(column, name);
  b.setAttribute("aria-label", `${DAY_LONG[day]}, ${shortDate(date)}: ${t("{0} passos", fmt(steps))}. ${t("Mudar")}`);
  b.addEventListener("click", () => openDay(date));
  return b;
}

function render() {
  if (!visible()) return;
  const today = todayLocal();
  const { stepGoal } = state.agenda.settings;
  const n = stepsOn(state.steps, today);
  const week = stepWeek(state.steps, today, stepGoal);
  text("#stepsCount", fmt(n));
  text("#stepsOf", stepGoal ? t("de {0} passos hoje", fmt(stepGoal)) : t("passos hoje"));
  const track = $("#stepsTrack");
  track.hidden = !stepGoal;
  const share = stepGoal ? Math.min(100, Math.round((n / stepGoal) * 100)) : 0;
  track.style.setProperty("--share", `${share}%`);
  track.setAttribute("aria-label", t("{0}% do objetivo de passos", share));
  text("#stepsNote", !stepGoal ? "Escolhe quantos passos queres dar por dia."
    : n >= stepGoal ? "Objetivo de hoje cumprido." : t("Faltam {0} passos.", fmt(stepGoal - n)));
  text("#stepsGoalOpen", stepGoal ? "Mudar objetivo" : "Escolher objetivo");
  const some = week.average > 0;
  $("#stepsWeek").hidden = !some;
  $("#stepsAverage").hidden = !some;
  if (!some) return;
  const box = $("#stepsDays");
  const focus = box.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  box.style.setProperty("--line", String(week.line ?? 0));
  box.classList.toggle("has-goal", week.line !== null);
  box.replaceChildren(...week.days.map(d => bar(d, today)));
  if (focus) box.querySelector(`[data-key="${focus}"]`)?.focus();
  text("#stepsAverage", t(stepGoal ? "Média de {0} por dia. O tracejado é o teu objetivo." : "Média de {0} por dia.", fmt(week.average)));
}

// ---------- Escrever os passos de um dia ----------

const clearError = form => {
  form.querySelector(".entry-error").textContent = "";
  form.querySelectorAll("[aria-invalid]").forEach(n => n.removeAttribute("aria-invalid"));
};
function fail(form, message, input) {
  form.querySelector(".entry-error").textContent = message;
  input.setAttribute("aria-invalid", "true");
  input.focus();
}

function fillDay() {
  const day = state.steps.find(d => d.date === $("#stepsDate").value);
  $("#stepsInput").value = day ? String(day.steps) : "";
}

export function openDay(date = todayLocal()) {
  clearError($("#stepsForm"));
  $("#stepsDate").max = todayLocal();
  $("#stepsDate").value = date;
  fillDay();
  dayDialog.open($("#stepsInput"));
}

function submitDay(event) {
  event.preventDefault();
  const form = event.currentTarget;
  clearError(form);
  const n = parseSteps($("#stepsInput").value);
  if (!(n <= MAX_STEPS)) return fail(form, t("Escreve um número de 0 a {0}.", fmt(MAX_STEPS)), $("#stepsInput"));
  const date = $("#stepsDate").value;
  if (!date || date > todayLocal()) return fail(form, "Escolhe um dia até hoje.", $("#stepsDate"));
  setSteps(date, n);
  dayDialog.close();
  return showToast("Passos guardados.");
}

// ---------- Objetivo ----------

function openGoal() {
  const { stepGoal, streakSteps } = state.agenda.settings;
  clearError($("#stepsGoalForm"));
  $("#stepsGoalInput").value = stepGoal ? String(stepGoal) : "";
  $("#stepsStreak").checked = streakSteps;
  $("#stepsGoalOff").hidden = !stepGoal;
  goalDialog.open($("#stepsGoalInput"));
}

function submitGoal(event) {
  event.preventDefault();
  const form = event.currentTarget;
  clearError(form);
  const stepGoal = normalizeStepGoal(parseSteps($("#stepsGoalInput").value));
  if (!stepGoal) return fail(form, t("Escreve um número de {0} a {1}.", fmt(GOAL.min), fmt(GOAL.max)), $("#stepsGoalInput"));
  updateSettings({ stepGoal, streakSteps: $("#stepsStreak").checked });
  goalDialog.close();
  return showToast("Objetivo guardado.");
}

// ---------- Receber do telemóvel ----------

// O código só existe aqui enquanto a app está aberta: na conta fica apenas o resumo dele.
let code = "";
let codeOwner = null;
let linked = null; // null = não se sabe; false = desligado; { lastAt } = ligado
let phone = /android/i.test(navigator.userAgent) ? "android" : "iphone";

// A app Android abre o Prumo com ?app=android. Vale só para esta janela: no browser fica tudo como estava.
const APP_KEY = "prumo-app-android";
function detectApp() {
  try {
    if (new URLSearchParams(location.search).get("app") === "android") sessionStorage.setItem(APP_KEY, "1");
    return sessionStorage.getItem(APP_KEY) === "1";
  } catch { return false; }
}
const inApp = detectApp();

const when = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

function renderPhone() {
  const signedIn = !!syncUserId();
  if (codeOwner !== syncUserId()) { code = ""; codeOwner = null; linked = null; }
  $("#phoneOut").hidden = signedIn;
  $("#phoneIn").hidden = !signedIn;
  if (!signedIn) return;
  text("#phoneStatus", linked === null ? "" : !linked ? "Ainda não está ligado."
    : linked.lastAt ? t("Ligado. Últimos passos recebidos a {0}.", when.format(new Date(linked.lastAt)))
    : "Código criado. Ainda não chegaram passos.");
  text("#phoneCreate", inApp ? (linked ? "Ligar outra vez" : "Ligar os passos") : linked ? "Criar outro código" : "Criar o meu código");
  $("#phoneCreate").className = code ? "secondary-button" : "primary-button";
  // Dentro da app não há nada para copiar: o código segue por esta ligação.
  $("#phoneAppIntro").hidden = !inApp;
  $("#phoneAppOpen").hidden = !(inApp && code);
  if (inApp && code) $("#phoneAppOpen").href = appLink(code);
  $("#phoneKind").hidden = inApp;
  $("#phoneOff").hidden = !linked;
  $("#phoneCodeBox").hidden = !code || inApp;
  $("#phoneNoCode").hidden = !!code || !linked || inApp;
  text("#phoneCode", code);
  text("#phoneAddress", STEPS_ADDRESS);
  document.querySelectorAll("#phoneKind button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === phone)));
  $("#phoneIphone").hidden = inApp || phone !== "iphone";
  $("#phoneAndroid").hidden = inApp || phone !== "android";
}

async function loadPhone() {
  const userId = syncUserId();
  if (!userId) return;
  const status = await stepCodeStatus();
  if (syncUserId() !== userId) return;
  codeOwner = userId;
  linked = status;
  if (status === false) code = "";
  renderPhone();
  if (status === null) text("#phoneStatus", "Não consegui confirmar. Vê se tens internet.");
}

function openPhone() {
  renderPhone();
  phoneDialog.open($("#stepsPhoneModal [data-dialog-close]"));
  loadPhone();
}

async function createCode() {
  if (linked !== false && !window.confirm(t(inApp ? "Só um telemóvel de cada vez manda passos. O que estava ligado, ou o atalho do iPhone, deixa de mandar. Ligar este?" : "O código antigo deixa de funcionar. Criar outro?"))) return;
  const button = $("#phoneCreate");
  const userId = syncUserId();
  button.disabled = true;
  const made = await createStepCode();
  button.disabled = false;
  if (syncUserId() !== userId) return;
  if (!made) { showToast("Não consegui criar o código. Tenta outra vez."); return; }
  code = made;
  codeOwner = userId;
  linked = { lastAt: null };
  renderPhone();
  // Se o browser não deixar abrir sozinho, fica o botão.
  if (inApp) { $("#phoneAppOpen").focus(); location.href = appLink(code); }
}

async function removeCode() {
  if (!window.confirm(t("O telemóvel deixa de mandar passos. Os que já cá estão ficam."))) return;
  if (!(await deleteStepCode())) { showToast("Não consegui desligar. Tenta outra vez."); return; }
  code = "";
  linked = false;
  renderPhone();
}

async function copy(value) {
  try {
    await navigator.clipboard.writeText(value);
    showToast("Copiado.");
  } catch {
    showToast("Não consegui copiar. Carrega no texto e copia à mão.");
  }
}

// ---------- Arranque ----------

export function showSteps() {
  render();
  refreshSteps();
}

export function init() {
  dayDialog = createDialog("stepsModal", { fallbackFocus: "#stepsAdd" });
  goalDialog = createDialog("stepsGoalModal", { fallbackFocus: "#stepsGoalOpen" });
  phoneDialog = createDialog("stepsPhoneModal", { fallbackFocus: "#stepsPhoneOpen" });
  onChange(render);
  $("#stepsAdd").addEventListener("click", () => openDay());
  $("#stepsForm").addEventListener("submit", submitDay);
  $("#stepsDate").addEventListener("change", fillDay);
  $("#stepsGoalOpen").addEventListener("click", openGoal);
  $("#stepsGoalForm").addEventListener("submit", submitGoal);
  $("#stepsGoalOff").addEventListener("click", () => { updateSettings({ stepGoal: null }); goalDialog.close(); showToast("Objetivo tirado."); });
  $("#stepsPhoneOpen").addEventListener("click", openPhone);
  $("#phoneCreate").addEventListener("click", createCode);
  $("#phoneOff").addEventListener("click", removeCode);
  $("#phoneKind").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (b) { phone = b.dataset.v; renderPhone(); }
  });
  $("#phoneCodeCopy").addEventListener("click", () => copy(code));
  $("#phoneAddressCopy").addEventListener("click", () => copy(STEPS_ADDRESS));
}
