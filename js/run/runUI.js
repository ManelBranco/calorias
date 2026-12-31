// runUI.js
// Separador Corrida: objetivo, próxima corrida, semana, gráficos e histórico.
// Tudo com DOM/textContent. As contas estão em runPlan.js.

import { state, onChange } from "../state.js";
import { el } from "../money/moneyFormat.js";
import { icon } from "../icons.js";
import { todayLocal, addDays } from "../utils.js";
import { t } from "../i18n.js";
import { currentPlan, setPaceMin } from "./runState.js";
import { byDate, activePlan } from "./runModel.js";
import { adapt, betterTime, easyPace, tempoPace, targetPace, clashes } from "./runPlan.js";
import { drawLongChart, drawPaceChart } from "./runCharts.js";
import { km, clock, longDate, shortDate, whenLabel, goalLabel, KIND_LABELS, DAY_LONG, DAY_SHORT, dayIndex } from "./runFormat.js";
import { init as initSteps, showSteps } from "./stepsUI.js";
import { init as initModals, openGoal, openLog, openGymDay } from "./runModals.js";

const $ = selector => document.querySelector(selector);
const IGNORED_KEY = "prumo-run-ignored"; // sugestão de ritmo recusada (só deste aparelho)
const FEW_RUNS = 5;

let legs = "ok";      // como estão as pernas: só para agora, não se guarda
let allRuns = false;
let drawn = "";

const isActive = () => $("#runView").classList.contains("active");
const text = (selector, value) => { $(selector).textContent = value; };

const WHAT = {
  easy: "Vai devagar. Deves conseguir falar enquanto corres.",
  long: "A mais importante da semana. Devagar, e podes caminhar um pouco se precisares.",
  goal: "É o grande dia. Começa mais devagar do que te apetece.",
  walk: "Bom passo, sem correr.",
};
const WHY = {
  painNow: "Com dor não se corre, hoje é só caminhar. Se inchar ou durar mais de dois dias, fala com um médico.",
  painBefore: "Ficaste com dor da última vez, por isso agora é a caminhar.",
  shorter: "Ficou mais curta porque tiveste alguma dor da última vez.",
  tired: "Podes passar para amanhã sem estragar o plano. Se fores hoje, vai mais devagar.",
  sore: "Tinhas os músculos doridos da última vez. Vai com calma.",
};

function renderGoal(s) {
  const { plan, week, weeks, at, finish } = s;
  text("#runTitle", goalLabel(plan));
  text("#runWhen", finish ? t("Acabado a {0}.", longDate(finish.run.date))
    : plan.startDate > todayLocal() ? t("Começa a {0} e acaba a {1}.", longDate(plan.startDate), longDate(s.endDate))
    : t(week.light ? "Até {0}. Semana {1} de {2}, uma semana leve." : "Até {0}. Semana {1} de {2}.", longDate(s.endDate), at + 1, weeks.length));
  const share = Math.round(s.share * 100);
  const track = $("#runTrack");
  track.setAttribute("aria-label", t("{0}% do plano", share));
  track.style.setProperty("--share", `${share}%`);
  text("#runFrom", plan.targetMin ? t("No início farias em cerca de {0} min", Math.round(s.nowAtGoal)) : t("Começaste em {0} km", km(plan.nowKm)));
  text("#runTo", plan.targetMin ? `${km(plan.targetMin)} min` : `${km(plan.goalKm)} km`);
}

function renderFinish({ plan, finish }) {
  $("#runFinish").hidden = !finish;
  if (!finish) return;
  const { run, reached } = finish;
  const done = t("{0} km em {1}", km(run.km), clock(run.secs));
  text("#runFinishTitle", reached ? "Conseguiste!" : "Plano acabado");
  text("#runFinishText", reached
    ? t("Fizeste {0}. Escolhe o próximo objetivo quando quiseres.", done)
    : t("Fizeste {0}. O objetivo era {1}, e já estás mais perto.", done, goalLabel(plan)));
}

function paceText(next, plan) {
  if (next.kind === "walk") return t("a caminhar");
  if (next.kind === "tempo") return t("a parte rápida a {0} por km", clock(tempoPace(plan)));
  if (next.kind === "goal" && plan.targetMin) return t("a {0} por km", clock(targetPace(plan)));
  return t("a cerca de {0} por km", clock(easyPace(plan)));
}

function renderNext({ plan, next: planned, week, finish }) {
  $("#runNext").hidden = !!finish || !planned;
  if (finish || !planned) return;
  const next = adapt(planned, state.run.runs, legs);
  text("#runNextTitle", KIND_LABELS[next.kind]);
  text("#runNextWhen", whenLabel(next.date));
  text("#runNextKm", `${km(next.km)} km`);
  text("#runNextPace", paceText(next, plan));
  // Um traço por quilómetro; o último pode ser só um bocado.
  $("#runNextKms").replaceChildren(...Array.from({ length: Math.ceil(next.km - 1e-6) }, (_, i) => {
    const bar = el("i");
    bar.style.flex = `${Math.min(1, next.km - i)} 0 0`;
    return bar;
  }));
  text("#runNextWhat", next.kind === "tempo" ? t("1 km leve, {0} km a ritmo, 1 km leve.", km(Math.round((next.km - 2) * 10) / 10)) : WHAT[next.kind]);
  document.querySelectorAll("#runLegs button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === legs)));
  text("#runLegsNote", next.why ? WHY[next.why] : week.repeated && next.kind === "long" ? "Repetes esta distância antes de subir. É assim que o corpo se habitua." : "");
  text("#runDone", next.kind === "walk" ? "Já caminhei" : "Já corri");
  $("#runDone").dataset.walk = String(next.kind === "walk");
}

const ignoredTime = () => { try { return localStorage.getItem(IGNORED_KEY); } catch { return null; } };

function renderBetter({ plan, finish }) {
  const better = finish ? null : betterTime(plan, state.run.runs.filter(r => r.date >= plan.startDate));
  const show = better !== null && ignoredTime() !== `${plan.id}|${better}`;
  $("#runBetter").hidden = !show;
  if (!show) return;
  $("#runBetter").dataset.min = String(better);
  text("#runBetterText", t("Pelas últimas corridas, já fazes {0} km em cerca de {1} min, em vez de {2}. A corrida leve passa de {3} para {4} por km.",
    km(plan.nowKm), km(better), km(plan.paceMin ?? plan.nowMin), clock(easyPace(plan)), clock(easyPace(plan, better))));
}

function dayCell(i, { week, next }, today) {
  const date = addDays(week.monday, i);
  const gym = state.agenda.settings.gymDays[i];
  const planned = week.sessions.find(s => s.date === date);
  // A próxima mostra o mesmo que o cartão: mais curta ou a caminhar, se houve dor.
  const session = planned && planned === next ? adapt(planned, state.run.runs) : planned;
  const run = session?.run ?? week.extra.find(r => r.date === date) ?? null;
  const cell = el("button", date === today ? "is-today" : "");
  cell.type = "button";
  cell.dataset.key = `run-day-${i}`;
  const marks = el("span", "run-marks");
  const said = [DAY_LONG[i]];
  if (run) {
    const mark = el("span", "is-run is-done");
    mark.append(icon("check"));
    marks.append(mark);
    said.push(t("corrida de {0} km feita", km(run.km)));
  } else if (session) {
    marks.append(el("span", session.missed ? "is-missed" : "is-run", km(session.km)));
    said.push(t(session.missed ? "corrida de {0} km por fazer" : session.kind === "walk" ? "caminhada de {0} km" : "corrida de {0} km", km(session.km)));
  }
  if (gym !== "n") {
    marks.append(el("span", "is-gym", gym === "l" ? "Pernas" : "Ginásio"));
    said.push(t(gym === "l" ? "ginásio, pernas" : "ginásio"));
  }
  cell.setAttribute("aria-label", `${said.join(", ")}. ${t("Mudar ginásio")}`);
  cell.append(DAY_SHORT[i], marks);
  cell.addEventListener("click", () => openGymDay(i));
  return cell;
}

function renderWeek(s) {
  const today = todayLocal();
  const { week } = s;
  text("#runWeekDone", t("{0} de {1} corridas", week.sessions.filter(x => x.run).length, week.sessions.length));
  const grid = $("#runDays");
  const focus = grid.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  grid.replaceChildren(...DAY_SHORT.map((_, i) => dayCell(i, s, today)));
  if (focus) grid.querySelector(`[data-key="${focus}"]`)?.focus();
  const { gymDays } = state.agenda.settings;
  const open = week.sessions.filter(x => !x.run && !x.missed).map(x => x.date);
  text("#runDaysNote", clashes(gymDays, open) ? "Não consegui fugir a todos os dias de pernas."
    : gymDays.includes("l") ? "Não há corridas no dia de pernas nem no dia a seguir."
    : "Toca num dia para dizer quando vais ao ginásio. As corridas afastam-se das pernas.");
}

function runRow(r) {
  const li = el("li");
  const b = el("button");
  b.type = "button";
  b.dataset.key = `run-${r.id}`;
  const left = el("span", "", `${km(r.km)} km`);
  left.append(el("small", "", `${DAY_SHORT[dayIndex(r.date)]}, ${shortDate(r.date)}${r.walk ? `, ${t("a caminhar")}` : ""}`));
  const right = el("span", "", clock(r.secs));
  right.append(el("small", "", `${t("{0} por km", clock(r.secs / r.km))}${r.hr ? `, ${r.hr} bpm` : ""}`));
  b.append(left, right, el("span", "sr-only", "Editar"));
  b.addEventListener("click", () => openLog({ run: r }));
  li.append(b);
  return li;
}

function renderRuns() {
  const runs = [...state.run.runs].sort(byDate).reverse();
  $("#runList").replaceChildren(...(allRuns ? runs : runs.slice(0, FEW_RUNS)).map(runRow));
  $("#runListEmpty").hidden = runs.length > 0;
  $("#runMore").hidden = runs.length <= FEW_RUNS;
  text("#runMore", allRuns ? "Ver menos" : t("Ver todas ({0})", runs.length));
}

function renderPast(current) {
  const past = state.run.plans.filter(p => p !== current).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  $("#runPast").hidden = past.length === 0;
  $("#runPastList").replaceChildren(...past.map(p => {
    const mine = state.run.runs.filter(r => r.planId === p.id && !r.walk);
    const li = el("li");
    const left = el("span", "", goalLabel(p));
    left.append(el("small", "", `${shortDate(p.startDate)}${p.endedOn ? ` – ${shortDate(p.endedOn)}` : ""}`));
    const right = el("span", "", p.status === "done" ? "Acabado" : "Parado");
    right.append(el("small", "", t("{0} corridas, {1} km", mine.length, km(Math.round(mine.reduce((sum, r) => sum + r.km, 0) * 10) / 10))));
    li.append(left, right);
    return li;
  }));
}

function renderCharts(s) {
  const runs = state.run.runs.filter(r => !r.walk).sort(byDate);
  const plan = s?.plan ?? null;
  $("#runPaceCard").hidden = runs.length < 2;
  // Só redesenha quando os dados ou o tema mudam.
  const key = JSON.stringify([state.theme, s?.weeks.map(w => [w.long, w.past, w.sessions.map(x => x.run?.km ?? x.km), !!w.sessions.at(-1).run, w.repeated]), runs, plan?.targetMin, plan?.goalKm]);
  if (key === drawn) return;
  drawn = key;
  if (s) drawLongChart($("#runLongChart"), $("#runLongTable"), s);
  if (runs.length >= 2) {
    drawPaceChart($("#runPaceChart"), $("#runPaceTable"), { runs, plan });
    const target = plan ? targetPace(plan) : null;
    $("#runPaceGoal").hidden = !target;
    if (target) text("#runPaceGoal", t("Objetivo, {0} por km", clock(target)));
  }
}

function render() {
  if (!isActive()) return;
  const s = currentPlan();
  $("#runEmpty").hidden = !!s;
  $("#runPlan").hidden = !s;
  if (s) {
    renderGoal(s);
    renderFinish(s);
    renderNext(s);
    renderBetter(s);
    renderWeek(s);
    $("#runWeekCard").hidden = !!s.finish;
  }
  renderRuns();
  renderPast(activePlan(state.run.plans));
  renderCharts(s);
}

export function showRun() {
  legs = "ok";
  render();
  showSteps();
}

export function init() {
  initModals(() => { legs = "ok"; render(); });
  initSteps();
  onChange(render);
  ["#runNewPlan", "#runEdit", "#runNextPlan"].forEach(id => $(id).addEventListener("click", openGoal));
  ["#runAdd", "#runEmptyAdd"].forEach(id => $(id).addEventListener("click", () => openLog()));
  $("#runDone").addEventListener("click", e => openLog({ walk: e.currentTarget.dataset.walk === "true" }));
  $("#runLegs").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (b) { legs = b.dataset.v; render(); }
  });
  $("#runBetterYes").addEventListener("click", () => setPaceMin(Number($("#runBetter").dataset.min)));
  $("#runBetterNo").addEventListener("click", () => {
    const plan = activePlan(state.run.plans);
    try { localStorage.setItem(IGNORED_KEY, `${plan.id}|${$("#runBetter").dataset.min}`); } catch { /* volta a aparecer */ }
    $("#runBetter").hidden = true;
  });
  $("#runMore").addEventListener("click", () => { allRuns = !allRuns; renderRuns(); });
}
