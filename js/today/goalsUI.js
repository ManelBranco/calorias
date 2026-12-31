// goalsUI.js
// Ecrã Hoje: a chama, os hábitos e a janela dos objetivos. Tudo com DOM/textContent.

import { state, onChange } from "../state.js";
import { updateSettings } from "../agenda/agendaState.js";
import { createDialog } from "../car/dialogs.js";
import { icon } from "../icons.js";
import { el } from "../money/moneyFormat.js";
import { onEditHabit } from "../agenda/entryModal.js";
import { fillAreaSelect } from "./areaSelect.js";
import { todayLocal, toLocalDateString, parseLocalDate, addDays, numberFormatter, showToast } from "../utils.js";
import { streakInfo, lastDays, isHabitOn, isSkipped, dayScore, FLAME_PERCENT, RESTORES_PER_MONTH, EVERY_DAY } from "./streakModel.js";
import {
  saveHabit, removeHabit, restoreHabit, endHabit, toggleHabit, setRest, recoverStreak, todaysGoals, evaluateToday,
} from "./habitsState.js";
import { resizeGlass } from "./waterState.js";
import { locale, lang, t, translateText, dayNames, monthNames } from "../i18n.js";

const $ = selector => document.querySelector(selector);
const DAY_LETTERS = lang === "pt" ? ["D", "S", "T", "Q", "Q", "S", "S"] : dayNames("narrow");
const DAY_NAMES = lang === "pt" ? ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"] : dayNames();
const STATUS_LABELS = { complete: "concluído", rest: "descanso", restored: "recuperado", open: "por concluir", off: "falhado" };
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const plural = (n, one, many) => `${numberFormatter.format(n)} ${t(n === 1 ? one : many)}`;

const shown = {};
function paint(root, name, model, build) {
  const key = JSON.stringify(model);
  if (shown[name] === key) return;
  shown[name] = key;
  const active = document.activeElement;
  const focusKey = active && root.contains(active) ? active.dataset.key : null;
  root.replaceChildren(...build(model));
  if (focusKey) root.querySelector(`[data-key="${CSS.escape(focusKey)}"]`)?.focus();
}

// ---------- Chama ----------

const MISSING = {
  tasks: n => plural(n, "tarefa", "tarefas"),
  habits: n => plural(n, "hábito", "hábitos"),
  water: n => plural(n, "copo de água", "copos de água"),
  food: () => t("registar uma refeição"),
  run: () => t("a corrida de hoje"),
  steps: n => t("{0} passos", numberFormatter.format(n)),
};

function joinList(parts) {
  return parts.length < 2 ? parts.join("") : t("{0} e {1}", parts.slice(0, -1).join(", "), parts.at(-1));
}

function flameNote(info, score) {
  if (score.total && score.done === score.total) return "Tudo feito por hoje";
  if (info.completeToday) return "A chama de hoje está acesa";
  if (info.restToday) return "Dia de descanso, a chama fica acesa";
  if (!score.total) return "Hoje não tens nada para fazer. A chama não se perde.";
  return score.need === 1 ? "Falta 1 para acender a chama" : t("Faltam {0} para acender a chama", score.need);
}

// O que ainda está por fazer, mesmo com a chama já acesa.
function missingNote(goals) {
  const open = goals.filter(g => g.done < g.total);
  if (!open.length) return "";
  return t("Por fazer: {0}", joinList(open.map(g => MISSING[g.kind](g.total - g.done))));
}

// Grava o dia e festeja se foi agora que ficou completo.
export function checkToday() {
  if (!evaluateToday()) return;
  const info = streakInfo(state.streakDays, todayLocal());
  showToast(info.count > 1 ? `Chama acesa! ${plural(info.count, "dia", "dias")} seguidos` : "Chama acesa! Volta amanhã para a manter");
  const flame = $("#flameIcon");
  if (!flame.animate || reducedMotion()) return;
  flame.animate(
    [{ transform: "scale(0.6)" }, { transform: "scale(1.28) rotate(-5deg)" }, { transform: "scale(0.94) rotate(3deg)" }, { transform: "scale(1)" }],
    { duration: 700, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)" }
  );
}

function missedLabel(dates, today) {
  if (dates.length === 1) {
    return dates[0] === addDays(today, -1) ? "Ontem falhaste o dia." : `Falhaste ${DAY_NAMES[parseLocalDate(dates[0]).getDay()]}.`;
  }
  return `Falhaste ${dates.length} dias.`;
}

export function renderFlame(today) {
  const info = streakInfo(state.streakDays, today);
  const card = $("#flameCard");
  card.classList.toggle("is-lit", info.litToday);
  $("#flameCount").textContent = numberFormatter.format(info.count);
  $("#flameUnit").textContent = info.count === 1 ? "dia seguido" : "dias seguidos";
  const goals = todaysGoals();
  const score = dayScore(goals);
  $("#flameNote").textContent = flameNote(info, score);
  $("#flameScore").hidden = !score.total;
  $("#scoreText").textContent = t("{0} de {1} que contam", score.done, score.total);
  $("#scorePercent").textContent = `${score.percent}%`;
  $("#scoreBar").style.setProperty("--done", `${score.percent}%`);
  $("#scoreBar").style.setProperty("--mark", `${FLAME_PERCENT}%`);
  $("#scoreMissing").textContent = info.restToday ? "" : missingNote(goals);

  const rest = $("#restButton");
  rest.hidden = info.completeToday;
  rest.textContent = info.restToday ? "Tirar descanso" : "Hoje descanso";
  rest.setAttribute("aria-pressed", String(info.restToday));

  paint($("#flameWeek"), "week", [today, lastDays(state.streakDays, today)], ([, days]) => days.map(({ date, status }) => {
    const li = el("li", `is-${status}`);
    const dow = parseLocalDate(date).getDay();
    const mark = el("i");
    if (status === "complete") mark.append(icon("check"));
    else if (status === "rest") mark.append(icon("moon"));
    else if (status === "restored") mark.append(icon("heart"));
    const letter = el("span", "", DAY_LETTERS[dow]);
    letter.setAttribute("aria-hidden", "true");
    li.append(mark, letter, el("span", "sr-only", `${DAY_NAMES[dow]}: ${t(STATUS_LABELS[status])}`));
    return li;
  }));

  const box = $("#flameRecover");
  const { recover } = info;
  box.hidden = !recover;
  if (recover) {
    const cost = recover.dates.length;
    $("#recoverText").textContent = recover.possible
      ? t("{0} Recupera a chama de {1}: usa {2} das {3} recuperações do mês ({4}).", missedLabel(recover.dates, today), plural(recover.count, "dia", "dias"), cost, RESTORES_PER_MONTH, info.restoresLeft === 1 ? t("resta 1") : t("restam {0}", info.restoresLeft))
      : `${missedLabel(recover.dates, today)} Já não tens recuperações que cheguem este mês.`;
    $("#recoverButton").hidden = !recover.possible;
  }
}

// ---------- Hábitos ----------

function daysLabel(days) {
  if (days === EVERY_DAY) return "Todos os dias";
  if (days === 62) return "Dias úteis";
  if (days === 65) return "Fim de semana";
  return [1, 2, 3, 4, 5, 6, 0].filter(d => days & (1 << d)).map(d => DAY_NAMES[d].slice(0, 3)).join(", ");
}

const shortDate = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
const dateLabel = date => shortDate.format(parseLocalDate(date));

function rangeLabel({ startDate, endDate }) {
  // Já começou e não tem fim: não há nada para dizer.
  if (startDate && !endDate && startDate <= todayLocal()) return "";
  if (startDate && endDate) return t("De {0} a {1}", dateLabel(startDate), dateLabel(endDate));
  if (startDate) return t("Desde {0}", dateLabel(startDate));
  return endDate ? t("Até {0}", dateLabel(endDate)) : "";
}

function habitRow({ habit, on, done }, today) {
  const li = el("li", `plan-row habit-row${done ? " is-done" : ""}${on ? "" : " is-off"}`);
  const name = el("button", "plan-text habit-name", habit.name);
  name.type = "button";
  name.dataset.key = `edit-${habit.id}`;
  name.append(el("small", "", habit.startTime ? `${t(daysLabel(habit.days))}, ${habit.startTime}` : daysLabel(habit.days)));
  const range = rangeLabel(habit);
  if (range) name.append(el("small", "", range));
  name.append(el("span", "sr-only", "Editar"));
  name.addEventListener("click", () => openHabit(habit));
  li.append(name);
  if (on) {
    const b = el("button", "plan-check");
    b.type = "button";
    b.dataset.key = `check-${habit.id}`;
    b.setAttribute("aria-pressed", String(done));
    b.setAttribute("aria-label", t("{0}: feito", habit.name));
    b.append(icon("check"));
    b.addEventListener("click", () => toggleHabit(habit.id, today));
    li.append(b);
  }
  return li;
}

export function renderHabits(today) {
  const done = new Set(state.habitChecks.filter(c => c.date === today && c.done).map(c => c.habitId));
  const ended = h => !!h.endDate && h.endDate < today;
  // Metade antiga de um hábito a que se mudaram os dias: só serve para o passado.
  const replaced = h => state.habits.some(o => o.name === h.name && o.startDate === addDays(h.endDate, 1));
  const old = state.habits.filter(h => ended(h) && !replaced(h)).sort((a, b) => b.endDate.localeCompare(a.endDate));
  $("#habitEnded").hidden = !old.length;
  $("#habitEndedCount").textContent = t("Acabados ({0})", old.length);
  paint($("#habitEndedList"), "ended", [today, old], () => old.map(habit => habitRow({ habit, on: false, done: false }, today)));
  // Os eventos semanais vivem na Agenda: passam sozinhos.
  const rows = state.habits.filter(h => !ended(h) && !h.event)
    .map(habit => ({ habit, on: isHabitOn(habit, today) && !isSkipped(state.habitChecks, habit.id, today), done: done.has(habit.id) }))
    .sort((a, b) => b.on - a.on || a.habit.position - b.habit.position);
  paint($("#habitList"), "habits", [today, rows], () => rows.map(r => habitRow(r, today)));
  $("#habitEmpty").hidden = rows.length > 0;
}

let habitDialog = null;
let editing = null;

function openHabit(habit = null, name = "") {
  editing = habit;
  $("#habitModalTitle").textContent = habit ? "Editar hábito" : "Novo hábito";
  $("#habitName").value = habit?.name ?? name;
  const days = habit?.days ?? EVERY_DAY;
  document.querySelectorAll("#habitDays button").forEach(b => b.setAttribute("aria-pressed", String((days & (1 << Number(b.dataset.day))) !== 0)));
  $("#habitStart").value = habit?.startDate ?? "";
  $("#habitEnd").value = habit?.endDate ?? "";
  $("#habitTimeStart").value = habit?.startTime ?? "";
  $("#habitTimeEnd").value = habit?.endTime ?? "";
  $("#habitEvent").checked = !!habit?.event;
  fillAreaSelect($("#habitArea"), habit?.area, $("#habitName"));
  $("#habitError").textContent = "";
  $("#habitDelete").hidden = !habit;
  habitDialog.open($("#habitName"));
}

function submitHabit(event) {
  event.preventDefault();
  const name = $("#habitName").value;
  const days = [...document.querySelectorAll('#habitDays [aria-pressed="true"]')].reduce((m, b) => m | (1 << Number(b.dataset.day)), 0);
  if (!name.trim()) { $("#habitError").textContent = "Dá um nome ao hábito."; return $("#habitName").focus(); }
  if (!days) { $("#habitError").textContent = "Escolhe pelo menos um dia."; return undefined; }
  const startDate = $("#habitStart").value || null;
  const endDate = $("#habitEnd").value || null;
  if (startDate && endDate && endDate < startDate) {
    $("#habitError").textContent = "A data de fim tem de ser depois da data de início.";
    return $("#habitEnd").focus();
  }
  const startTime = $("#habitTimeStart").value || null;
  const endTime = $("#habitTimeEnd").value || null;
  const isEvent = $("#habitEvent").checked;
  if (endTime && !startTime) { $("#habitError").textContent = "Indica também a hora de início."; return $("#habitTimeStart").focus(); }
  if (endTime && endTime <= startTime) { $("#habitError").textContent = "A hora de fim tem de ser depois da hora de início."; return $("#habitTimeEnd").focus(); }
  if (isEvent && !endTime) { $("#habitError").textContent = "Um evento precisa de hora de início e de fim."; return $("#habitTimeStart").focus(); }
  try {
    saveHabit({ id: editing?.id, name, days, startDate, endDate, startTime, endTime, event: isEvent, area: $("#habitArea").value || null });
  } catch {
    $("#habitError").textContent = "Já tens 20 hábitos. Apaga um para juntares outro.";
    return undefined;
  }
  habitDialog.close();
  return undefined;
}

function deleteHabit() {
  const habit = editing;
  if (!habit) return;
  // Acaba hoje e guarda-se o que já foi feito; um hábito já acabado é que sai de vez.
  let undo;
  if (habit.endDate && habit.endDate < todayLocal()) {
    const removed = removeHabit(habit.id);
    undo = () => restoreHabit(removed);
  } else undo = endHabit(habit.id, todayLocal());
  habitDialog.close();
  showToast("Hábito apagado", { actionLabel: "Anular", onAction: undo });
}

// ---------- Objetivos (água e o que conta para a chama) ----------

let goalsDialog = null;
const liters = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });

function renderGoalsForm() {
  const { waterGoal, glassMl, streakWater, streakFood, streakRun, stepGoal, streakSteps } = state.agenda.settings;
  $("#waterGoalValue").textContent = plural(waterGoal, "copo", "copos");
  $("#waterGoalTotal").textContent = `São ${liters.format((waterGoal * glassMl) / 1000)} L por dia`;
  $("#waterGoalLess").disabled = waterGoal <= 1;
  $("#waterGoalMore").disabled = waterGoal >= 40;
  document.querySelectorAll("#glassSizes button").forEach(b => b.setAttribute("aria-pressed", String(Number(b.dataset.ml) === glassMl)));
  if (document.activeElement !== $("#glassMlInput")) $("#glassMlInput").value = String(glassMl);
  $("#streakWaterInput").checked = streakWater;
  $("#streakFoodInput").checked = streakFood;
  $("#streakRunInput").checked = streakRun;
  $("#streakStepsRow").hidden = !stepGoal;
  $("#streakStepsInput").checked = streakSteps;
}

function changeGoal(delta) {
  updateSettings({ waterGoal: state.agenda.settings.waterGoal + delta });
  renderGoalsForm();
}

// Mantém os litros do dia: com copos maiores, o objetivo passa a ter menos copos.
function changeGlass(ml) {
  const { waterGoal, glassMl } = state.agenda.settings;
  if (ml === glassMl) return;
  updateSettings({ glassMl: ml, waterGoal: Math.min(40, Math.max(1, Math.round((waterGoal * glassMl) / ml))) });
  resizeGlass(todayLocal(), ml);
  renderGoalsForm();
}

export function openGoals() {
  renderGoalsForm();
  goalsDialog.open($("#waterGoalMore"));
}

// ---------- Arranque ----------

export function init() {
  onChange(checkToday);
  onEditHabit(habit => openHabit(habit));
  habitDialog = createDialog("habitModal", { fallbackFocus: "#newHabitButton" });
  goalsDialog = createDialog("goalsModal");

  $("#restButton").addEventListener("click", () => {
    const { restToday } = streakInfo(state.streakDays, todayLocal());
    setRest(!restToday);
    if (!restToday) showToast("Bom descanso. A chama fica acesa", { actionLabel: "Anular", onAction: () => setRest(false) });
  });
  $("#recoverButton").addEventListener("click", () => {
    if (recoverStreak()) showToast(`Chama recuperada: ${plural(streakInfo(state.streakDays, todayLocal()).count, "dia", "dias")}`);
  });
  $("#flameGoalsButton").addEventListener("click", openGoals);
  $("#waterEdit").addEventListener("click", openGoals);

  $("#newHabitButton").addEventListener("click", () => openHabit());
  $("#habitIdeas").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (b) openHabit(null, b.textContent);
  });
  $("#habitForm").addEventListener("submit", submitHabit);
  $("#habitDelete").addEventListener("click", deleteHabit);
  $("#habitThisMonth").addEventListener("click", () => {
    const today = parseLocalDate(todayLocal());
    $("#habitStart").value = toLocalDateString(new Date(today.getFullYear(), today.getMonth(), 1));
    $("#habitEnd").value = toLocalDateString(new Date(today.getFullYear(), today.getMonth() + 1, 0));
  });
  $("#habitDays").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (b) b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true"));
  });

  $("#waterGoalLess").addEventListener("click", () => changeGoal(-1));
  $("#waterGoalMore").addEventListener("click", () => changeGoal(1));
  $("#glassSizes").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (b) { changeGlass(Number(b.dataset.ml)); $("#glassMlInput").value = b.dataset.ml; }
  });
  $("#glassMlInput").addEventListener("change", e => {
    const ml = Number(e.target.value);
    const valid = Number.isInteger(ml) && ml >= 50 && ml <= 1000;
    e.target.setAttribute("aria-invalid", String(!valid));
    if (valid) changeGlass(Math.round(ml / 10) * 10);
  });
  $("#streakWaterInput").addEventListener("change", e => updateSettings({ streakWater: e.target.checked }));
  $("#streakFoodInput").addEventListener("change", e => updateSettings({ streakFood: e.target.checked }));
  $("#streakRunInput").addEventListener("change", e => updateSettings({ streakRun: e.target.checked }));
  $("#streakStepsInput").addEventListener("change", e => updateSettings({ streakSteps: e.target.checked }));
}

