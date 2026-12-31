// areasUI.js
// Hoje: as áreas da vida, a mais parada, e o resumo de cada mês. Tudo com DOM/textContent.

import { state } from "../state.js";
import { updateSettings } from "../agenda/agendaState.js";
import { openEntryModal } from "../agenda/entryModal.js";
import { createDialog } from "../car/dialogs.js";
import { upcomingRuns } from "../run/runState.js";
import { mondayOf } from "../run/runPlan.js";
import { el } from "../money/moneyFormat.js";
import { todayLocal, parseLocalDate, toLocalDateString, addDays } from "../utils.js";
import { plannedBetween } from "../gym/gymState.js";
import { itemsBetween, areaWeeks, stalledArea, defaultAreaName } from "./areasModel.js";
import { areaName, areaById } from "./areaSelect.js";
import { locale, lang, t, dayNames, monthNames, capitalize } from "../i18n.js";

const $ = selector => document.querySelector(selector);
const DAY_NAMES = lang === "pt" ? ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"] : dayNames();
const MONTHS = monthNames();
const MON_FIRST = [1, 2, 3, 4, 5, 6, 0];
const CELL_LABELS = { done: "feito", planned: "marcado", missed: "ficou por fazer" };
const dayName = date => DAY_NAMES[parseLocalDate(date).getDay()];
const longDate = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" });
const LEVELS = 3;

let tab = "week";
let areaDialog = null;
let monthDialog = null;
let openArea = null;
let month = null; // { ym, date }
let describe = () => ({ level: 0, text: "" });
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

function button(className, key, onClick, ...children) {
  const b = el("button", className);
  b.type = "button";
  b.dataset.key = key;
  b.append(...children);
  b.addEventListener("click", onClick);
  return b;
}

function itemsIn(start, end) {
  const now = new Date();
  const pad = n => String(n).padStart(2, "0");
  return itemsBetween({
    start, end, today: toLocalDateString(now), clock: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    entries: state.agenda.entries, habits: state.habits, checks: state.habitChecks, runs: state.run.runs, planned: upcomingRuns(),
    gym: [...state.gym.logs.map(l => ({ ...l, done: true })), ...plannedBetween(start, addDays(end, 1))],
  });
}

function weekAreas(today) {
  const monday = mondayOf(today);
  return areaWeeks(state.agenda.settings.areas, itemsIn(monday, addDays(monday, 6)), monday, today);
}

// Abre a tarefa, o evento ou o dia do hábito. Com moveTo, já com o dia novo escrito.
function openItem(item, moveTo) {
  areaDialog.close();
  if (item.source === "entry") openEntryModal({ entry: { id: item.id }, moveTo });
  else openEntryModal({ habit: { id: item.id }, date: item.date, moveTo });
}

// ---------- Cartão ----------

function stallBlock(weeks, today) {
  const area = stalledArea(weeks);
  if (!area) return weeks.some(a => a.total) ? [el("p", "stall-none", "Nenhuma área está parada")] : [];
  const last = area.missed.at(-1);
  const n = area.missed.length;
  const box = el("div", "stall");
  box.append(
    el("strong", "", t("{0}: a área mais parada", areaName(area))),
    el("p", "", n === 1
      ? t("Ficou por fazer: {0}, {1}.", last.title, dayName(last.date))
      : t("Ficaram {0} coisas por fazer esta semana. A última foi {1}, {2}.", n, last.title, dayName(last.date))),
    button("secondary-button", "stall-move", () => openItem(last, today), "Marcar para outro dia"),
  );
  return [box];
}

function weekCells(area, today) {
  const box = el("span", "area-cells");
  const monday = mondayOf(today);
  area.cells.forEach((status, i) => {
    const cell = el("i", `is-${status}${addDays(monday, i) === today ? " is-today" : ""}`);
    if (status !== "none") cell.append(el("span", "sr-only", `${DAY_NAMES[MON_FIRST[i]]}: ${t(CELL_LABELS[status])}. `));
    box.append(cell);
  });
  return box;
}

function areaRow(area, index, today) {
  const status = area.paused ? t("Em pausa") : tab === "goals" ? "" : area.total ? t("{0} de {1}", area.done, area.total) : t("Nada marcado");
  const row = button(`area-row${area.paused ? " is-paused" : ""}`, `area-${area.id}`, () => openAreaSheet(area.id),
    el("span", "area-rank", String(index + 1)), el("strong", "", areaName(area)), el("em", "", status));
  if (tab === "goals") {
    const goals = el("span", "area-goals");
    if (area.goals.length) area.goals.forEach(g => goals.append(el("span", "", g)));
    else goals.append(el("small", "", "Toca para escreveres um objetivo"));
    row.append(goals);
  } else if (!area.paused) row.append(weekCells(area, today));
  const li = el("li");
  li.append(row);
  return li;
}

export function renderAreas(today) {
  const weeks = weekAreas(today);
  paint($("#areaStall"), "stall", [today, stalledArea(weeks), weeks.some(a => a.total)], () => stallBlock(weeks, today));
  document.querySelectorAll("#areaTabs button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.tab === tab)));
  // Em dezembro já se fala do ano que vem.
  $("#areaGoalsTab").textContent = t("Em {0}", addDays(today, 31).slice(0, 4));
  $("#areaDays").hidden = $("#areaKey").hidden = tab !== "week";
  paint($("#areaList"), "areas", [today, tab, weeks], () => weeks.map((a, i) => areaRow(a, i, today)));
  if (areaDialog.isOpen()) renderSheet(weeks);
  if (monthDialog.isOpen()) renderMonth();
}

// ---------- Janela de uma área ----------

const areas = () => state.agenda.settings.areas;
const patchArea = (id, patch) => updateSettings({ areas: areas().map(a => (a.id === id ? { ...a, ...patch } : a)) });

function moveArea(delta) {
  const list = [...areas()];
  const from = list.findIndex(a => a.id === openArea);
  const [area] = list.splice(from, 1);
  list.splice(from + delta, 0, area);
  updateSettings({ areas: list });
}

// Guarda o nome e os objetivos escritos, se mudaram.
function saveSheet() {
  const area = areaById(openArea);
  if (!area) return;
  const name = $("#areaName").value.trim();
  const goals = $("#areaGoals").value.split("\n").map(g => g.replace(/\s+/g, " ").trim()).filter(Boolean);
  const kept = !name || name === t(defaultAreaName(area.id)) ? null : name;
  if (kept !== area.name || JSON.stringify(goals) !== JSON.stringify(area.goals)) patchArea(area.id, { name: kept, goals });
}

// Um hábito sem hora ocupa uma linha só, com os dias feitos.
function groupHabits(items) {
  const seen = new Set();
  return items.flatMap(i => {
    if (i.source !== "habit" || i.dated) return [i];
    if (seen.has(i.id)) return [];
    seen.add(i.id);
    const own = items.filter(o => o.source === "habit" && o.id === i.id);
    return [{ ...i, done: own.every(o => o.done), info: t("{0} de {1} dias", own.filter(o => o.done).length, own.length) }];
  });
}

function sheetItem(item) {
  const li = el("li", `plan-row${item.done ? " is-done" : ""}`);
  const info = item.info ?? [dayName(item.date), item.time, item.event ? t("evento") : "", item.done ? t("feito") : ""].filter(Boolean).join(", ");
  const editable = item.dated;
  const text = editable ? button("plan-text habit-name", `item-${item.id}-${item.date}`, () => openItem(item), item.title) : el("span", "plan-text", t(item.title));
  text.append(el("small", "", info));
  li.append(text);
  return li;
}

function renderSheet(weeks) {
  const index = weeks.findIndex(a => a.id === openArea);
  const area = weeks[index];
  $("#areaModalTitle").textContent = areaName(area);
  $("#areaRank").textContent = t("Prioridade {0} de {1}", index + 1, weeks.length);
  $("#areaUp").disabled = index === 0;
  $("#areaDown").disabled = index === weeks.length - 1;
  $("#areaPause").textContent = area.paused ? "Voltar a contar" : "Pôr em pausa";
  $("#areaPauseNote").textContent = area.paused ? "Em pausa: o que é desta área não conta para a chama." : "Em pausa, o que é desta área deixa de contar para a chama.";
  paint($("#areaItems"), "sheet", area.items, items => (items.length ? groupHabits(items).map(sheetItem) : [el("li", "plan-empty", "Nada marcado esta semana.")]));
}

function openAreaSheet(id) {
  openArea = id;
  const area = areaById(id);
  $("#areaName").value = areaName(area);
  $("#areaGoals").value = area.goals.join("\n");
  renderSheet(weekAreas(todayLocal()));
  areaDialog.open($("#areaModal [data-dialog-close]"));
}

// ---------- Resumo do mês ----------

const monthEnd = ym => toLocalDateString(new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0));
const shiftMonth = (ym, delta) => toLocalDateString(new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + delta, 1)).slice(0, 7);

function tally(rows) {
  const ul = el("ul", "tally");
  rows.forEach(([name, value]) => {
    const li = el("li");
    li.append(el("span", "", name));
    if (value !== undefined) li.append(el("strong", "", String(value)));
    ul.append(li);
  });
  return ul;
}

function renderMonth() {
  const today = todayLocal();
  const { ym, date } = month;
  const first = `${ym}-01`;
  const end = monthEnd(ym);
  const last = end < today ? end : today;
  const items = itemsIn(first, last).filter(i => i.done);
  const active = new Set(items.map(i => i.date)).size;
  const elapsed = Number(last.slice(8, 10));
  $("#monthYear").textContent = ym.slice(0, 4);
  $("#monthModalTitle").textContent = capitalize(MONTHS[Number(ym.slice(5, 7)) - 1]);
  $("#monthNext").disabled = shiftMonth(ym, 1) > today.slice(0, 7);
  $("#monthLead").textContent = items.length
    ? t("Coisas feitas: {0}. Dias com alguma coisa feita: {1} de {2}.", items.length, active, elapsed)
    : t("Ainda não há nada feito neste mês.");

  const lead = (parseLocalDate(first).getDay() + 6) % 7;
  const cells = Array.from({ length: Number(end.slice(8, 10)) }, (_, i) => {
    const d = addDays(first, i);
    return { d, level: d > today ? null : Math.min(LEVELS, describe(d).level) };
  });
  paint($("#monthGrid"), "month", [ym, date, today, cells], () => [
    ...MON_FIRST.map(d => { const s = el("span", "", DAY_NAMES[d].slice(0, 3)); s.setAttribute("aria-hidden", "true"); return s; }),
    ...Array.from({ length: lead }, () => el("span")),
    ...cells.map(({ d, level }) => {
      const b = button("", `day-${d}`, () => { month.date = d; renderMonth(); }, String(Number(d.slice(8, 10))));
      b.setAttribute("aria-label", longDate.format(parseLocalDate(d)));
      if (level === null) b.disabled = true;
      else { b.dataset.level = String(level); b.setAttribute("aria-pressed", String(d === date)); }
      return b;
    }),
  ]);

  const own = items.filter(i => i.date === date);
  $("#monthDay").replaceChildren(
    el("h3", "", capitalize(longDate.format(parseLocalDate(date)))),
    own.length ? tally(own.map(i => [i.source === "run" ? t(i.title) : i.title])) : el("p", "", "Nada feito neste dia."),
    el("p", "month-kinds", describe(date).text),
  );
  const per = areas().map(a => [areaName(a), items.filter(i => i.area === a.id).length]).filter(r => r[1]).sort((a, b) => b[1] - a[1]);
  const none = items.filter(i => !i.area).length;
  if (none) per.push([t("Sem área"), none]);
  $("#monthAreas").hidden = !per.length;
  $("#monthTally").replaceChildren(tally(per));
}

export function openMonth(ym, date) {
  const today = todayLocal();
  const end = monthEnd(ym);
  month = { ym, date: date ?? (end < today ? end : today) };
  renderMonth();
  monthDialog.open($("#monthModal [data-dialog-close]"));
}

function changeMonth(delta) {
  const ym = shiftMonth(month.ym, delta);
  const today = todayLocal();
  if (ym > today.slice(0, 7)) return;
  const end = monthEnd(ym);
  month = { ym, date: end < today ? end : today };
  renderMonth();
}

// ---------- Arranque ----------

// describeDay(date): { level, text } com tudo o que foi registado nesse dia.
export function init({ describeDay }) {
  describe = describeDay;
  areaDialog = createDialog("areaModal", { onClose: saveSheet });
  monthDialog = createDialog("monthModal");
  $("#areaDays").replaceChildren(...MON_FIRST.map(d => el("span", "", DAY_NAMES[d].slice(0, 3))));
  $("#areaTabs").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    tab = b.dataset.tab;
    renderAreas(todayLocal());
  });
  $("#areaName").addEventListener("change", saveSheet);
  $("#areaGoals").addEventListener("change", saveSheet);
  $("#areaUp").addEventListener("click", () => moveArea(-1));
  $("#areaDown").addEventListener("click", () => moveArea(1));
  $("#areaPause").addEventListener("click", () => patchArea(openArea, { paused: !areaById(openArea).paused }));
  $("#areaAdd").addEventListener("click", () => {
    const area = openArea;
    areaDialog.close();
    openEntryModal({ date: todayLocal(), area });
  });
  $("#monthPrev").addEventListener("click", () => changeMonth(-1));
  $("#monthNext").addEventListener("click", () => changeMonth(1));
}
