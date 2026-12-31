// runModals.js
// Janelas da Corrida: objetivo, juntar ou editar corrida e dia de ginásio.

import { state } from "../state.js";
import { createDialog } from "../car/dialogs.js";
import { updateSettings } from "../agenda/agendaState.js";
import { el } from "../money/moneyFormat.js";
import { showToast, todayLocal, addDays, decimalToInput } from "../utils.js";
import { t } from "../i18n.js";
import { currentPlan, startPlan, endPlans, saveRun, removeRun, restoreRun } from "./runState.js";
import { normalizePlan, normalizeRun, activePlan } from "./runModel.js";
import { previewPlan, startingPoint, mondayOf, adapt } from "./runPlan.js";
import { km, clock, longDate, DAY_LONG } from "./runFormat.js";

const $ = selector => document.querySelector(selector);
const DISTANCES = [5, 10, 15, 21.1];

// Vazio ou texto que não é um número dá NaN (nunca adivinhar um valor).
function num(input) {
  const s = $(input).value.trim().replace(/\s/g, "").replace(",", ".");
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}
const pick = (box, value) => $(box).querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === String(value))));
const picked = box => $(box).querySelector('[aria-pressed="true"]')?.dataset.v ?? "";
function onPick(box, fn) {
  $(box).addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    pick(box, b.dataset.v);
    fn(b.dataset.v);
  });
}

// ---------- Objetivo ----------

let goalDialog = null;
let draft = null;

const nextMonday = () => addDays(mondayOf(todayLocal()), 7);

function readGoal() {
  const other = $("#runGoalOther").value.trim();
  return normalizePlan({
    id: "novo", goalKm: other ? num("#runGoalOther") : Number(picked("#runGoalKm")),
    targetMin: picked("#runGoalAim") === "time" ? num("#runGoalTime") || -1 : null,
    nowKm: num("#runNowKm"), nowMin: num("#runNowMin"), perWeek: Number(picked("#runPerWeek")),
    startDate: picked("#runStart") === "monday" ? nextMonday() : todayLocal(),
  });
}

// Ritmo de hoje e do objetivo têm de ser possíveis (2:50 a 25:00 por km).
const possible = (minutes, distance) => minutes * 60 / distance >= 170 && minutes * 60 / distance <= 1500;

function renderGoal() {
  const timed = picked("#runGoalAim") === "time";
  $("#runGoalTimeBox").hidden = !timed;
  if ($("#runGoalOther").value.trim()) pick("#runGoalKm", "");
  const nowKm = num("#runNowKm");
  const nowMin = num("#runNowMin");
  const known = nowKm > 0 && nowMin > 0;
  $("#runNowPace").textContent = !known ? "" : possible(nowMin, nowKm) ? t("Dá {0} por quilómetro.", clock(nowMin * 60 / nowKm)) : t("Confirma a distância e o tempo.");

  const plan = readGoal();
  const ok = plan && possible(plan.nowMin, plan.nowKm) && (!plan.targetMin || possible(plan.targetMin, plan.goalKm));
  const say = (title, text) => $("#runGoalResult").replaceChildren(el("strong", "", title), el("p", "", text));
  draft = null;
  $("#runGoalSave").disabled = true;
  if (!ok) {
    const missing = !known ? t("Escreve quantos quilómetros corres hoje e em quanto tempo.")
      : timed && !(num("#runGoalTime") > 0) ? t("Escreve em quantos minutos queres fazer.")
      : t("Confirma os números em cima.");
    return say(t("Falta um dado"), missing);
  }
  const p = previewPlan(plan, state.agenda.settings.gymDays, state.run.runs);
  if (p.reached) return say(t("Isso já consegues"), t("Escolhe mais quilómetros ou um tempo mais rápido."));
  if (p.tooLong) {
    return say(t("{0} semanas é muito", p.weeks), p.firstKm
      ? t("Começa por {0} km e depois faz outro plano.", km(p.firstKm))
      : t("Começa por {0} minutos e depois faz outro plano.", p.firstMin));
  }
  draft = plan;
  $("#runGoalSave").disabled = false;
  const why = p.byPace
    ? t("Hoje farias essa distância em cerca de {0} min. Contei com melhorar 1% por semana, que é uma estimativa.", Math.round(p.nowAtGoal))
    : t("É o tempo para passar de {0} para {1} km sem subir mais de 10% de cada vez.", km(plan.nowKm), km(plan.goalKm));
  return say(t("{0} semanas", p.weeks), `${why} ${t("Acabas a {0}.", longDate(p.endDate))}`);
}

export function openGoal() {
  const current = activePlan(state.run.plans);
  const finished = !!currentPlan()?.finish;
  const recent = startingPoint(state.run.runs, todayLocal());
  // Depois de um plano acabado, sugere a distância seguinte.
  const goalKm = !current ? 5 : finished ? DISTANCES.find(d => d > current.goalKm) ?? current.goalKm : current.goalKm;
  $("#runGoalForm").reset();
  pick("#runGoalKm", goalKm);
  $("#runGoalOther").value = DISTANCES.includes(goalKm) ? "" : decimalToInput(goalKm);
  const timed = !finished && !!current?.targetMin;
  pick("#runGoalAim", timed ? "time" : "finish");
  $("#runGoalTime").value = timed ? decimalToInput(current.targetMin) : "";
  const from = recent ? { km: recent.km, min: recent.secs / 60 } : current ? { km: current.nowKm, min: current.paceMin ?? current.nowMin } : null;
  $("#runNowKm").value = from ? decimalToInput(from.km) : "";
  $("#runNowMin").value = from ? decimalToInput(from.min) : "";
  $("#runNowHint").textContent = recent ? "É a tua corrida mais longa dos últimos 30 dias. Muda se quiseres." : "Uma corrida tua, medida há pouco tempo.";
  pick("#runPerWeek", current?.perWeek ?? 3);
  // Ao domingo, com a corrida de hoje já feita, só dá para começar na segunda.
  const today = todayLocal();
  pick("#runStart", mondayOf(today) === addDays(today, -6) && state.run.runs.some(r => r.date === today) ? "monday" : "today");
  $("#runGoalStop").hidden = !current || finished;
  $("#runGoalKeep").hidden = !current;
  $("#runGoalSave").textContent = current ? "Começar este plano" : "Usar este plano";
  renderGoal();
  goalDialog.open($("#runGoalKm button"));
}

function submitGoal(event) {
  event.preventDefault();
  if (!draft) return;
  startPlan(draft);
  goalDialog.close();
  window.scrollTo(0, 0);
  showToast("Plano criado. Boas corridas!");
}

function stopPlan() {
  if (!window.confirm(t("Parar este plano? As corridas ficam guardadas."))) return;
  endPlans();
  goalDialog.close();
  showToast("Plano parado.");
}

// ---------- Juntar ou editar corrida ----------

let logDialog = null;
let editing = null;
let suggestedWalk = false;

const painValue = () => (picked("#runPain") === "spot" ? picked("#runPainHow") : picked("#runPain"));

function renderLog() {
  const walk = picked("#runLogKind") === "walk";
  const pain = painValue();
  const week = currentPlan()?.week;
  $("#runPainHowBox").hidden = picked("#runPain") !== "spot";
  $("#runLogNote").textContent = pain === "pain" ? t("A próxima passa a caminhada. Só voltas a correr quando a dor passar. Se inchar ou durar mais de dois dias, fala com um médico.")
    : pain === "bit" ? t(walk ? "Volta a caminhar da próxima vez, até a dor passar." : "A próxima fica mais curta e leve.")
    : pain === "stitch" ? t("É normal e não muda o plano. Da próxima vez, abranda ou caminha até passar.")
    : pain === "sore" ? t("É normal. A próxima fica leve.")
    : !walk && picked("#runEffort") === "hard" && week?.hardRepeats && $("#runLogDate").value >= week.monday ? t("Repetes esta semana antes de subir. É normal.")
    : "";
  const secs = (num("#runLogMin") || 0) * 60 + (num("#runLogSec") || 0);
  const distance = num("#runLogKm");
  $("#runLogPace").textContent = distance > 0 && secs > 0 ? t("Dá {0} por quilómetro.", clock(secs / distance)) : "";
}

export function openLog({ run = null, walk = false } = {}) {
  editing = run;
  suggestedWalk = walk;
  $("#runLogForm").reset();
  const today = todayLocal();
  $("#runLogTitle").textContent = run ? "Editar corrida" : "Juntar corrida";
  pick("#runLogKind", (run ? run.walk : suggestedWalk) ? "walk" : "run");
  const next = adapt(currentPlan()?.next, state.run.runs, walk ? "pain" : "ok");
  $("#runLogKm").placeholder = next ? decimalToInput(next.km) : "5";
  $("#runLogKm").value = run ? decimalToInput(run.km) : "";
  $("#runLogMin").value = run ? String(Math.floor(run.secs / 60)) : "";
  $("#runLogSec").value = run ? String(run.secs % 60) : "";
  $("#runLogHr").value = run?.hr ?? "";
  $("#runLogDate").max = today;
  $("#runLogDate").value = run?.date ?? today;
  pick("#runEffort", run?.effort ?? "right");
  const spot = run && ["bit", "pain"].includes(run.pain);
  pick("#runPain", spot ? "spot" : run?.pain ?? "none");
  pick("#runPainHow", spot ? run.pain : "bit");
  $("#runLogError").textContent = "";
  $("#runLogForm").querySelectorAll("[aria-invalid]").forEach(n => n.removeAttribute("aria-invalid"));
  $("#runLogDelete").hidden = !run;
  renderLog();
  logDialog.open($("#runLogKm"));
}

function submitLog(event) {
  event.preventDefault();
  const fail = (message, field) => {
    $("#runLogForm").querySelectorAll("[aria-invalid]").forEach(n => n.removeAttribute("aria-invalid"));
    $("#runLogError").textContent = message;
    $(field).setAttribute("aria-invalid", "true");
    $(field).focus();
  };
  const distance = num("#runLogKm");
  if (!(distance > 0)) return fail("Escreve a distância, por exemplo 3,5.", "#runLogKm");
  const min = num("#runLogMin");
  if (Number.isNaN(min)) return fail("Escreve os minutos.", "#runLogMin");
  const sec = $("#runLogSec").value.trim() === "" ? 0 : num("#runLogSec");
  if (!(sec >= 0 && sec < 60)) return fail("Os segundos vão de 0 a 59.", "#runLogSec");
  const hr = $("#runLogHr").value.trim() === "" ? null : num("#runLogHr");
  if (hr !== null && !(hr >= 40 && hr <= 230)) return fail("A pulsação vai de 40 a 230.", "#runLogHr");
  const date = $("#runLogDate").value;
  if (!date || date > todayLocal()) return fail("Escolhe um dia até hoje.", "#runLogDate");
  const data = { km: distance, secs: min * 60 + sec, hr, date, walk: picked("#runLogKind") === "walk", effort: picked("#runEffort"), pain: painValue() };
  if (!normalizeRun({ id: "x", ...data })) return fail("Confirma a distância e o tempo: esse ritmo não é possível.", "#runLogMin");
  const before = currentPlan();
  saveRun(data, editing?.id ?? null);
  const after = currentPlan();
  logDialog.close();
  const won = !before?.finish && after?.finish;
  showToast(won ? (after.finish.reached ? "Conseguiste o teu objetivo!" : "Acabaste o plano.") : data.walk ? "Caminhada guardada." : "Corrida guardada.");
  if (won) window.scrollTo(0, 0);
  return undefined;
}

function deleteRun() {
  const removed = editing && removeRun(editing.id);
  logDialog.close();
  if (removed) showToast("Corrida apagada.", { actionLabel: "Anular", onAction: () => restoreRun(removed) });
}

// ---------- Dia de ginásio ----------

let gymDialog = null;
let gymDay = 0;

export function openGymDay(index) {
  gymDay = index;
  $("#runGymTitle").textContent = DAY_LONG[index];
  pick("#runGymPick", state.agenda.settings.gymDays[index]);
  gymDialog.open($('#runGymPick [aria-pressed="true"]'));
}

export function init(onLogged) {
  goalDialog = createDialog("runGoalModal", { fallbackFocus: "#runNewPlan" });
  logDialog = createDialog("runLogModal", { fallbackFocus: "#runAdd", onClose: onLogged });
  gymDialog = createDialog("runGymModal");

  onPick("#runGoalKm", () => { $("#runGoalOther").value = ""; renderGoal(); });
  ["#runGoalAim", "#runPerWeek", "#runStart"].forEach(box => onPick(box, renderGoal));
  ["#runGoalTime", "#runNowKm", "#runNowMin"].forEach(id => $(id).addEventListener("input", renderGoal));
  $("#runGoalOther").addEventListener("input", () => {
    if (!$("#runGoalOther").value.trim() && !picked("#runGoalKm")) pick("#runGoalKm", 5);
    renderGoal();
  });
  $("#runGoalForm").addEventListener("submit", submitGoal);
  $("#runGoalStop").addEventListener("click", stopPlan);

  ["#runLogKind", "#runEffort", "#runPain", "#runPainHow"].forEach(box => onPick(box, renderLog));
  ["#runLogKm", "#runLogMin", "#runLogSec", "#runLogDate"].forEach(id => $(id).addEventListener("input", renderLog));
  $("#runLogForm").addEventListener("submit", submitLog);
  $("#runLogDelete").addEventListener("click", deleteRun);

  onPick("#runGymPick", value => {
    const days = [...state.agenda.settings.gymDays];
    days[gymDay] = value;
    updateSettings({ gymDays: days.join("") });
    gymDialog.close();
  });
}
